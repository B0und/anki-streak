#include "anki.h"
#include <QDateTime>
#include <QEventLoop>
#include <QFile>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
#include <QNetworkAccessManager>
#include <QNetworkProxy>
#include <QNetworkReply>
#include <QTimeZone>
#include <stdexcept>
#include <time.h>

namespace {
QJsonObject action(const QString &name, const QJsonObject &params = {}) {
    return {{"action", name}, {"version", 6}, {"params", params}};
}

QJsonValue result(const QJsonObject &reply) {
    if (!reply.value("error").isNull() || !reply.contains("result"))
        throw std::runtime_error("AnkiConnect action failed");
    return reply["result"];
}

QJsonArray batch(const QJsonArray &actions) {
    QNetworkAccessManager manager;
    manager.setProxy(QNetworkProxy::NoProxy);
    QNetworkRequest request(QUrl("http://127.0.0.1:8765/"));
    request.setHeader(QNetworkRequest::ContentTypeHeader, "application/json");
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::ManualRedirectPolicy);
    request.setTransferTimeout(15000);
    auto body = QJsonDocument(action("multi", {{"actions", actions}})).toJson(QJsonDocument::Compact);
    auto reply = manager.post(request, body);
    QEventLoop loop;
    QObject::connect(reply, &QNetworkReply::finished, &loop, &QEventLoop::quit);
    if (!reply->isFinished())
        loop.exec();
    if (reply->error() || reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt() != 200)
        throw std::runtime_error("AnkiConnect unavailable");
    auto replies = result(QJsonDocument::fromJson(reply->readAll()).object()).toArray();
    if (replies.size() != actions.size())
        throw std::runtime_error("Incomplete AnkiConnect response");
    QJsonArray values;
    for (const auto &entry : replies)
        values.append(result(entry.toObject()));
    return values;
}

QJsonObject findCards(const QString &query) { return action("findCards", {{"query", query}}); }

qsizetype count(const QJsonValue &cards) {
    if (!cards.isArray())
        throw std::runtime_error("Invalid card search result");
    return cards.toArray().size();
}

QJsonObject queries() {
    QFile file(":/catalog.json");
    if (!file.open(QFile::ReadOnly))
        throw std::runtime_error("Missing study queries");
    return QJsonDocument::fromJson(file.readAll()).object()["studyPolicy"].toObject();
}
} // namespace

QJsonObject studyClock() {
    const auto now = QDateTime::currentDateTime();
    // CLOCK_BOOTTIME includes suspend. A wall-clock step changes the estimated boot time.
    timespec elapsed{};
    clock_gettime(CLOCK_BOOTTIME, &elapsed);
    const auto boot = now.toMSecsSinceEpoch() - elapsed.tv_sec * 1000 - elapsed.tv_nsec / 1000000;
    static auto reference = boot;
    if (qAbs(boot - reference) > 2000)
        reference = boot;
    return {{"at", now.toMSecsSinceEpoch()},
            {"offset", now.offsetFromUtc() * 1000},
            {"zone", QString::fromUtf8(QTimeZone::systemTimeZoneId())},
            {"changes", reference}};
}

QJsonObject readAnki(const QJsonObject &prefs, const QString &saved, bool force, QJsonObject &decks,
                     QString &profile, QJsonObject &revision) {
    static const auto policy = queries();
    const auto excluded = prefs["excluded"].toArray();
    auto settings = prefs;
    settings.remove("excluded");
    auto snapshot = [&] {
        return QJsonObject{{"clock", studyClock()}, {"prefs", settings}, {"excluded", excluded}};
    };
    const auto started = snapshot();
    const auto info = batch({action("getActiveProfile"), action("deckNamesAndIds")});
    const auto activeProfile = info[0].toString();
    if (activeProfile.isEmpty() || !info[1].isObject())
        throw std::runtime_error("Missing Anki profile");
    if (activeProfile != profile) {
        profile = activeProfile;
        force = true;
        settings.remove("lastNotificationDay");
    }
    // Check metadata as well as notifications, without opening Anki's database.
    const auto previous = revision;
    revision = {};
    try {
        const auto media = batch({action("getMediaDirPath")}).first().toString();
        if (QFileInfo(media).isAbsolute()) {
            const auto path = QFileInfo(media).absolutePath() + "/collection.anki2";
            const QFileInfo database(path), wal(path + "-wal");
            if (database.isFile()) {
                revision = {{"path", path}, {"modified", database.lastModified().toMSecsSinceEpoch()},
                            {"size", database.size()}, {"walModified", wal.lastModified().toMSecsSinceEpoch()},
                            {"walSize", wal.size()}};
            }
        }
    } catch (const std::exception &) {
        // Older providers can still refresh on demand and on the safety timer.
        revision = {};
    }
    const auto names = info[1].toObject();
    QStringList active;
    decks = {};
    for (auto it = names.begin(); it != names.end(); ++it) {
        const auto id = QString::number(it.value().toInteger());
        decks[id] = it.key();
        if (excluded.contains(id))
            active.append(id);
    }
    const auto filter = active.isEmpty() ? QString() : " -did:" + active.join(',');
    const auto today = policy["ratedTodaySearch"].toString();
    QJsonArray actions{findCards(today), findCards(policy["newTodaySearch"].toString()),
                       findCards(policy["introducedSearch"].toString()),
                       findCards(policy["dueSearch"].toString() + filter)};
    if (!active.isEmpty())
        actions.append(findCards(today + filter));

    auto historyQueries = [&](int start, int length) {
        QJsonArray queries;
        for (int day = start; day < start + length; ++day)
            queries.append(findCards(policy["ratedDaysAgoPrefix"].toString() + QString::number(day)));
        return queries;
    };
    const bool live = force || revision.isEmpty() || revision != previous || saved.isEmpty();
    const auto replies = batch(actions);
    QJsonObject observed{{"today", count(replies[0])},
                         {"newToday", count(replies[1])},
                         {"introduced", count(replies[2])},
                         {"dueReviews", count(replies[3])}};
    if (!active.isEmpty())
        observed["includedToday"] = count(replies[4]);

    QJsonObject history;
    if (live) {
        QJsonArray days;
        const int required = policy["historyWeeks"].toInt() * 7 - 1;
        while (days.size() < required || !days.contains(0)) {
            const int remaining = required - days.size();
            const auto length = remaining > 0 ? qMin(remaining, 32) : 32;
            for (const auto &cards : batch(historyQueries(days.size() + 1, length))) {
                days.append(count(cards));
                if (days.size() >= required && days.last() == 0)
                    break;
            }
        }
        history["live"] = days;
    } else {
        history["saved"] = saved;
        history["unchanged"] = true;
    }
    if (batch({action("getActiveProfile")}).first().toString() != activeProfile)
        throw std::runtime_error("Anki profile changed during refresh");
    return {{"phase", "refresh"},
            {"force", force},
            {"started", started},
            {"finished", snapshot()},
            {"knownDecks", QJsonArray::fromStringList(decks.keys())},
            {"observed", observed},
            {"history", history}};
}
