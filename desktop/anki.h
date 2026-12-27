#pragma once

#include <QJsonObject>

QJsonObject studyClock();

// Blocking loopback queries, called only from the refresh worker.
QJsonObject readAnki(const QJsonObject &prefs, const QString &saved, bool force, QJsonObject &decks,
                     QString &profile, QJsonObject &revision);
