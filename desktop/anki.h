#pragma once

#include <QJsonObject>

QJsonObject studyClock();

// Blocking loopback queries, called only from the refresh worker.
QJsonObject readAnki(const QJsonObject &prefs, QJsonObject &decks, QString &profile);
