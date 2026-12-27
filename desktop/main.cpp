#include "Services.h"
#include "anki.h"
#include <QDBusConnection>
#include <QDBusInterface>
#include <QFile>
#include <QFileInfo>
#include <QFileSystemWatcher>
#include <QFutureWatcher>
#include <QGuiApplication>
#include <QIcon>
#include <QJsonDocument>
#include <QQmlApplicationEngine>
#include <QQmlContext>
#include <QSettings>
#include <QQuickStyle>
#include <QQuickWindow>
#include <QtConcurrent>

extern "C" char *streak_evaluate(const char *);
extern "C" void streak_free(char *);

static QJsonObject evaluate(const QJsonObject &request) {
    auto output = streak_evaluate(QJsonDocument(request).toJson(QJsonDocument::Compact).constData());
    if (!output)
        throw std::runtime_error("Invalid study request");
    auto result = QJsonDocument::fromJson(output).object();
    streak_free(output);
    return result;
}

static QJsonObject refreshStudy(QJsonObject prefs, QString saved, bool force, QString profile, QJsonObject revision) {
    QJsonObject decks;
    try {
        auto result = evaluate(readAnki(prefs, saved, force, decks, profile, revision));
        if (result["kind"] == "loading")
            result = evaluate(readAnki(prefs, saved, true, decks, profile, revision));
        if (result["kind"] == "ready") {
            prefs.remove("excluded");
            result["progress"] = evaluate({{"phase", "progress"}, {"activity", result}, {"prefs", prefs}});
        }
        result.insert("revision", revision);
        result.insert("decks", decks);
        result.insert("profile", profile);
        return result;
    } catch (const std::exception &) {
        return evaluate({{"phase", "fallback"}, {"saved", saved}, {"clock", studyClock()}});
    }
}

class Desktop : public QObject {
    Q_OBJECT
    Q_CLASSINFO("D-Bus Interface", "com.ankistreak.Desktop")
    QFutureWatcher<QJsonObject> watcher;
    const QString executable = QCoreApplication::applicationFilePath();
    QSettings settings;
    QJsonObject current;
    bool pending = false;
    QFileSystemWatcher changes;
    QJsonObject revision;

    void watchCollection(const QString &path) {
        if (path.isEmpty()) return;
        const QStringList targets{path, path + "-wal", QFileInfo(path).absolutePath()};
        const auto watched = changes.files() + changes.directories();
        for (const auto &old : watched)
            if (!targets.contains(old)) changes.removePath(old);
        for (const auto &target : targets)
            if (!watched.contains(target)) changes.addPath(target);
    }

  public:
    Desktop() {
        auto invalidate = [this] {
            revision = {};
            emit collectionChanged();
        };
        connect(&changes, &QFileSystemWatcher::fileChanged, this, invalidate);
        connect(&changes, &QFileSystemWatcher::directoryChanged, this, invalidate);
        connect(&watcher, &QFutureWatcher<QJsonObject>::finished, this, [this] {
            if (pending) {
                pending = false;
                refresh(current, true);
                return;
            }
            QJsonObject result;
            try {
                result = watcher.result();
            } catch (...) {
                result.insert("kind", "unavailable");
            }
            const auto observed = result.take("revision").toObject();
            const auto collection = observed["path"].toString();
            watchCollection(collection);
            if (result["kind"] == "ready" && changes.files().contains(collection))
                revision = observed;
            else
                revision = {};
            const auto policy = result.take("policy").toObject();
            if (policy.contains("snapshot")) {
                const auto profile = result.value("profile").toString();
                if (profile != settings.value("profile").toString())
                    settings.remove("lastNotificationDay");
                settings.setValue("profile", profile);
                settings.setValue("snapshot", policy["snapshot"].toString());
            }
            const auto reward = policy["reward"].toObject();
            if (reward["notification"].toBool()) {
                QDBusInterface notifications("org.freedesktop.Notifications",
                                             "/org/freedesktop/Notifications",
                                             "org.freedesktop.Notifications");
                auto reply = notifications.call("Notify", "Anki Streak", uint(0), "anki-streak",
                                                labels["rewardToast"].toString(), labels["cheers"].toString(),
                                                QStringList{}, QVariantMap{}, -1);
                if (reply.type() == QDBusMessage::ReplyMessage)
                    settings.setValue("lastNotificationDay", reward["day"].toString());
            }
            emit updated(result);
        });
    }
    QJsonObject labels;
    Q_INVOKABLE void widgetMask(QQuickWindow *window, const QRect &card) {
        if (window && !card.isEmpty()) {
            window->setMask(QRegion(card));
            window->update(); // Commit the Wayland input region even if the card did not move.
        }
    }
    Q_INVOKABLE bool openAnki() { return QProcess::startDetached("anki", QStringList{}); }
    Q_INVOKABLE void restart() {
        auto bus = QDBusConnection::sessionBus();
        bus.unregisterService("com.ankistreak.Desktop");
        if (QProcess::startDetached(executable, QStringList{}))
            QCoreApplication::quit();
        else
            bus.registerService("com.ankistreak.Desktop");
    }
    Q_INVOKABLE void refresh(QJsonObject prefs, bool force) {
        prefs.insert("lastNotificationDay", settings.value("lastNotificationDay").toString());
        if (watcher.isRunning()) {
            if (prefs != current || force) {
                pending = true;
                current = prefs;
            }
            return;
        }
        current = prefs;
        watcher.setFuture(QtConcurrent::run(refreshStudy, prefs, settings.value("snapshot").toString(), force,
                                            settings.value("profile").toString(), revision));
    }
  public slots:
    void activate(bool widget) { emit requested(widget); }
  signals:
    void collectionChanged();
    void requested(bool widget);
    void updated(QJsonObject study);
};

int main(int argc, char **argv) {
    QGuiApplication app(argc, argv);
    QQuickStyle::setStyle("Fusion");
    app.setOrganizationName("AnkiStreak");
    app.setApplicationName("anki-streak");
    app.setDesktopFileName("anki-streak");
    app.setWindowIcon(QIcon(":/app-icon.png"));
    const bool widget = app.arguments().contains("--widget");
    auto bus = QDBusConnection::sessionBus();
    const QString service = "com.ankistreak.Desktop";
    if (bus.isConnected() && !bus.registerService(service)) {
        auto reply = QDBusInterface(service, "/", service, bus).call("activate", widget);
        return reply.type() == QDBusMessage::ReplyMessage ? 0 : 1;
    }
    Desktop desktop;
    bus.registerObject("/", &desktop, QDBusConnection::ExportAllSlots);
    QFile file(":/catalog.json");
    if (!file.open(QFile::ReadOnly))
        return 1;
    const auto catalog = QJsonDocument::fromJson(file.readAll()).object();
    const QString locale = QLocale().language() == QLocale::Russian ? "ru" : "en";
    desktop.labels = catalog[locale].toObject();
    Services services;
    QQmlApplicationEngine engine;
    auto context = engine.rootContext();
    context->setContextProperty("backend", &desktop);
    context->setContextProperty("services", &services);
    context->setContextProperty("catalog", catalog);
    context->setContextProperty("labels", desktop.labels);
    context->setContextProperty("widgetOnly", widget);
    engine.load(QUrl("qrc:/Main.qml"));
    if (engine.rootObjects().isEmpty())
        return 1;
    return app.exec();
}

#include "main.moc"
