#include "anki.h"

#include <QDateTime>
#include <QEventLoop>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonParseError>
#include <QNetworkAccessManager>
#include <QNetworkProxy>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QSet>
#include <QTimeZone>
#include <QTimer>
#include <QUrl>
#include <QVector>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <stdexcept>

namespace {

constexpr int kAnkiConnectVersion = 6;
constexpr int kRequestTimeoutMs = 15000;
constexpr qint64 kHistoryDays = 17 * 7;
constexpr qint64 kHistoryReadDays = kHistoryDays - 1;
constexpr qint64 kHistoryExtensionBatch = 32;

[[noreturn]] void fail(const QString &message) {
  throw std::runtime_error(message.toStdString());
}

QJsonObject postJson(const QJsonObject &payload) {
  QNetworkAccessManager manager;
  manager.setProxy(QNetworkProxy(QNetworkProxy::NoProxy));

  QNetworkRequest request(QUrl(QStringLiteral("http://127.0.0.1:8765/")));
  request.setHeader(QNetworkRequest::ContentTypeHeader,
                    QStringLiteral("application/json"));
  request.setRawHeader("Accept", "application/json");
  request.setAttribute(QNetworkRequest::RedirectPolicyAttribute,
                       QNetworkRequest::ManualRedirectPolicy);
  request.setTransferTimeout(kRequestTimeoutMs);

  QNetworkReply *reply =
      manager.post(request, QJsonDocument(payload).toJson(QJsonDocument::Compact));
  if (reply == nullptr) fail(QStringLiteral("AnkiConnect request could not start"));

  bool timedOut = false;
  QEventLoop loop;
  QTimer timer;
  timer.setSingleShot(true);
  QObject::connect(reply, &QNetworkReply::finished, &loop, &QEventLoop::quit);
  QObject::connect(&timer, &QTimer::timeout, &loop, [&]() {
    timedOut = true;
    reply->abort();
    loop.quit();
  });
  timer.start(kRequestTimeoutMs);
  if (!reply->isFinished()) loop.exec();

  const QNetworkReply::NetworkError networkError = reply->error();
  const QVariant statusAttribute =
      reply->attribute(QNetworkRequest::HttpStatusCodeAttribute);
  const QByteArray body = reply->readAll();
  const QString networkErrorText = reply->errorString();
  delete reply;

  if (timedOut) fail(QStringLiteral("AnkiConnect request timed out"));
  if (networkError != QNetworkReply::NoError) {
    fail(QStringLiteral("AnkiConnect request failed: ") + networkErrorText);
  }
  if (!statusAttribute.isValid() || statusAttribute.toInt() != 200) {
    fail(QStringLiteral("AnkiConnect returned an unexpected HTTP status"));
  }

  QJsonParseError parseError;
  const QJsonDocument document = QJsonDocument::fromJson(body, &parseError);
  if (parseError.error != QJsonParseError::NoError || !document.isObject()) {
    fail(QStringLiteral("AnkiConnect returned invalid JSON"));
  }

  const QJsonObject root = document.object();
  const QJsonValue error = root.value(QStringLiteral("error"));
  if (!error.isUndefined() && !error.isNull()) {
    const QString detail =
        error.isString() ? error.toString() : QStringLiteral("unknown error");
    fail(QStringLiteral("AnkiConnect error: ") + detail);
  }
  return root;
}

QJsonObject actionObject(const QString &action, const QJsonObject &params = QJsonObject()) {
  QJsonObject object;
  object.insert(QStringLiteral("action"), action);
  object.insert(QStringLiteral("version"), kAnkiConnectVersion);
  object.insert(QStringLiteral("params"), params);
  return object;
}

QJsonObject findCardsAction(const QString &query) {
  QJsonObject params;
  params.insert(QStringLiteral("query"), query);
  return actionObject(QStringLiteral("findCards"), params);
}

QJsonArray runMulti(const QJsonArray &actions) {
  QJsonObject params;
  params.insert(QStringLiteral("actions"), actions);
  const QJsonObject root =
      postJson(actionObject(QStringLiteral("multi"), params));
  const QJsonValue result = root.value(QStringLiteral("result"));
  if (!result.isArray()) fail(QStringLiteral("AnkiConnect multi result was not an array"));
  const QJsonArray replies = result.toArray();
  if (replies.size() != actions.size()) {
    fail(QStringLiteral("AnkiConnect multi result count did not match"));
  }
  return replies;
}

QJsonValue resultOf(const QJsonArray &replies, qsizetype index) {
  if (index < 0 || index >= replies.size()) {
    fail(QStringLiteral("AnkiConnect response was incomplete"));
  }
  const QJsonValue entry = replies.at(index);
  if (!entry.isObject()) fail(QStringLiteral("AnkiConnect returned an invalid action result"));
  const QJsonObject object = entry.toObject();
  const QJsonValue error = object.value(QStringLiteral("error"));
  if (!error.isUndefined() && !error.isNull()) {
    const QString detail =
        error.isString() ? error.toString() : QStringLiteral("unknown error");
    fail(QStringLiteral("AnkiConnect action error: ") + detail);
  }
  if (!object.contains(QStringLiteral("result"))) {
    fail(QStringLiteral("AnkiConnect action result was missing"));
  }
  return object.value(QStringLiteral("result"));
}

qint64 cardCount(const QJsonValue &result) {
  if (!result.isArray()) fail(QStringLiteral("AnkiConnect findCards result was not an array"));
  return static_cast<qint64>(result.toArray().size());
}

QStringList parseKnownDecks(const QJsonValue &result) {
  if (!result.isObject()) fail(QStringLiteral("AnkiConnect deck data was not an object"));
  const QJsonObject decks = result.toObject();
  QSet<QString> ids;
  for (auto it = decks.constBegin(); it != decks.constEnd(); ++it) {
    const QJsonValue value = it.value();
    if (!value.isDouble()) fail(QStringLiteral("AnkiConnect deck id was invalid"));
    const double numeric = value.toDouble();
    if (!std::isfinite(numeric) || numeric < 0.0 || std::floor(numeric) != numeric ||
        numeric > 9007199254740991.0) {
      fail(QStringLiteral("AnkiConnect deck id was invalid"));
    }
    ids.insert(QString::number(static_cast<qint64>(numeric)));
  }
  QStringList known(ids.cbegin(), ids.cend());
  std::sort(known.begin(), known.end(), [](const QString &left, const QString &right) {
    return left.toULongLong() < right.toULongLong();
  });
  return known;
}

QJsonObject readClock() {
  const QDateTime now = QDateTime::currentDateTime();
  QTimeZone zone(QTimeZone::systemTimeZoneId());
  if (!zone.isValid()) zone = QTimeZone::systemTimeZone();
  if (!zone.isValid()) zone = QTimeZone::utc();
  QByteArray zoneId = zone.id();
  if (zoneId.isEmpty()) zoneId = QByteArrayLiteral("UTC");

  QJsonObject clock;
  clock.insert(QStringLiteral("at"), now.toMSecsSinceEpoch());
  clock.insert(QStringLiteral("zone"), QString::fromUtf8(zoneId));
  clock.insert(QStringLiteral("offset"),
               static_cast<qint64>(zone.offsetFromUtc(now)) * 1000);
  // Desktop has no Android broadcast-stored counter; clock fields detect zone changes.
  clock.insert(QStringLiteral("changes"), 0);
  return clock;
}

QJsonObject filteredPrefs(const QJsonObject &prefs) {
  static const char *const keys[] = {
      "milestone",
      "reviewTarget",
      "newTarget",
      "streakTarget",
      "animate",
      "notifications",
      "lastCelebrationDay",
      "lastNotificationDay",
  };
  QJsonObject selected;
  for (const char *rawKey : keys) {
    const QString key = QString::fromLatin1(rawKey);
    if (!prefs.contains(key)) continue;
    const QJsonValue value = prefs.value(key);
    if (value.isString()) selected.insert(key, value.toString());
  }
  return selected;
}

QJsonObject snapshot(const QJsonObject &clock,
                     const QJsonObject &prefs,
                     const QStringList &excluded) {
  QJsonArray excludedArray;
  for (const QString &id : excluded) excludedArray.append(id);
  QJsonObject value;
  value.insert(QStringLiteral("clock"), clock);
  value.insert(QStringLiteral("prefs"), prefs);
  value.insert(QStringLiteral("excluded"), excludedArray);
  return value;
}

}  // namespace

QJsonObject readAnki(
    const QJsonObject &prefs,
    const QStringList &excluded,
    const QString &saved,
    bool force) {
  const QJsonObject startedClock = readClock();
  const QJsonObject selectedPrefs = filteredPrefs(prefs);
  const QStringList excludedDecks = excluded;

  QStringList knownDecks;
  if (!excludedDecks.isEmpty()) {
    QJsonArray preflight;
    preflight.append(actionObject(QStringLiteral("deckNamesAndIds")));
    const QJsonArray replies = runMulti(preflight);
    knownDecks = parseKnownDecks(resultOf(replies, 0));
  }

  const QSet<QString> excludedSet(excludedDecks.cbegin(), excludedDecks.cend());
  QStringList active;
  for (const QString &id : knownDecks) {
    if (excludedSet.contains(id)) active.append(id);
  }
  const QString activeDid = active.join(QLatin1Char(','));

  const bool liveHistory = force || saved.isEmpty();

  QJsonArray actions;
  const auto appendFind = [&actions](const QString &query) {
    const qsizetype index = actions.size();
    actions.append(findCardsAction(query));
    return index;
  };

  const qsizetype todayIndex = appendFind(QStringLiteral("prop:rated=0"));
  const qsizetype newTodayIndex = appendFind(QStringLiteral("introduced:1"));
  const qsizetype introducedIndex =
      appendFind(QStringLiteral("introduced:31 -introduced:1"));

  QString dueQuery = QStringLiteral("is:due -is:suspended -is:buried");
  if (!active.isEmpty()) dueQuery += QStringLiteral(" -did:") + activeDid;
  const qsizetype dueIndex = appendFind(dueQuery);

  qsizetype includedTodayIndex = -1;
  if (!active.isEmpty()) {
    includedTodayIndex =
        appendFind(QStringLiteral("prop:rated=0 -did:") + activeDid);
  }

  qsizetype historyStart = -1;
  if (liveHistory) {
    historyStart = actions.size();
    for (qint64 day = 1; day <= kHistoryReadDays; ++day) {
      actions.append(findCardsAction(QStringLiteral("prop:rated=-") +
                                     QString::number(day)));
    }
  }

  const QJsonArray replies = runMulti(actions);
  const qint64 today = cardCount(resultOf(replies, todayIndex));
  const qint64 newToday = cardCount(resultOf(replies, newTodayIndex));
  const qint64 introduced = cardCount(resultOf(replies, introducedIndex));
  const qint64 dueReviews = cardCount(resultOf(replies, dueIndex));
  const qint64 includedToday =
      includedTodayIndex >= 0
          ? cardCount(resultOf(replies, includedTodayIndex))
          : 0;

  QVector<qint64> historyDays;
  if (liveHistory) {
    historyDays.reserve(static_cast<qsizetype>(kHistoryReadDays));
    for (qint64 offset = 0; offset < kHistoryReadDays; ++offset) {
      historyDays.append(cardCount(resultOf(replies, historyStart + offset)));
    }

    bool hasZero = false;
    for (const qint64 count : historyDays) {
      if (count == 0) {
        hasZero = true;
        break;
      }
    }

    if (!hasZero) {
      qint64 nextDay = kHistoryReadDays + 1;
      while (true) {
        QJsonArray extension;
        for (qint64 i = 0; i < kHistoryExtensionBatch; ++i) {
          extension.append(findCardsAction(
              QStringLiteral("prop:rated=-") + QString::number(nextDay + i)));
        }
        const QJsonArray extensionReplies = runMulti(extension);
        bool foundZero = false;
        for (qint64 i = 0; i < kHistoryExtensionBatch; ++i) {
          const qint64 count =
              cardCount(resultOf(extensionReplies, static_cast<qsizetype>(i)));
          historyDays.append(count);
          if (count == 0) {
            foundZero = true;
            break;
          }
        }
        if (foundZero) break;
        nextDay += kHistoryExtensionBatch;
      }
    }
  }

  QJsonObject history;
  if (liveHistory) {
    QJsonArray live;
    for (const qint64 count : historyDays) live.append(count);
    history.insert(QStringLiteral("live"), live);
  } else {
    history.insert(QStringLiteral("saved"), saved);
  }

  QJsonObject observed;
  observed.insert(QStringLiteral("today"), today);
  observed.insert(QStringLiteral("newToday"), newToday);
  observed.insert(QStringLiteral("introduced"), introduced);
  observed.insert(QStringLiteral("dueReviews"), dueReviews);
  if (!active.isEmpty() && today > 0 && dueReviews == 0) {
    observed.insert(QStringLiteral("includedToday"), includedToday);
  }

  QJsonArray knownDecksArray;
  for (const QString &id : knownDecks) knownDecksArray.append(id);

  const QJsonObject finishedClock = readClock();
  QJsonObject request;
  request.insert(QStringLiteral("phase"), QStringLiteral("refresh"));
  request.insert(QStringLiteral("force"), force);
  request.insert(QStringLiteral("started"),
                 snapshot(startedClock, selectedPrefs, excludedDecks));
  request.insert(QStringLiteral("finished"),
                 snapshot(finishedClock, selectedPrefs, excludedDecks));
  request.insert(QStringLiteral("knownDecks"), knownDecksArray);
  request.insert(QStringLiteral("observed"), observed);
  request.insert(QStringLiteral("history"), history);
  return request;
}
