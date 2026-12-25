#pragma once

#include <QJsonObject>
#include <QString>
#include <QStringList>

// Reads a study refresh request from the local AnkiConnect v6 endpoint.
//
// The function performs synchronous read-only AnkiConnect requests and must be
// called from a worker thread with access to a Qt event loop. It returns the
// refresh request expected by the study policy engine. Provider, network, and
// response failures throw std::runtime_error.
//
// `prefs` is the stored study preference map, `excluded` the configured deck
// ids, `saved` the cached last-review-activity snapshot (empty when absent), and
// `force` requests a fresh live history read instead of using `saved`.
QJsonObject readAnki(
    const QJsonObject &prefs,
    const QStringList &excluded,
    const QString &saved,
    bool force);
