#pragma once

#include <QBuffer>
#include <QClipboard>
#include <QDesktopServices>
#include <QFile>
#include <QGuiApplication>
#include <QImageReader>
#include <QJsonDocument>
#include <QJsonObject>
#include <QProcess>
#include <QQuickItemGrabResult>
#include <QTemporaryDir>
#include <QUrl>

class Services : public QObject {
    Q_OBJECT
    QTemporaryDir directory;
    QProcess process;

  public:
    Services() {
        connect(&process, &QProcess::readyReadStandardOutput, this, [this] {
            while (process.canReadLine()) {
                const auto message = QJsonDocument::fromJson(process.readLine()).object();
                const auto event = message["event"].toString();
                const auto value = message["value"];
                if (event == "browser") {
                    const QUrl url(value.toString());
                    if (url.scheme() == "https" || (url.scheme() == "http" && url.host() == "localhost"))
                        QDesktopServices::openUrl(url);
                } else if (!event.isEmpty()) {
                    emit received(event, value.toVariant());
                }
            }
        });
        connect(&process, &QProcess::errorOccurred, this, &Services::unavailable);
        connect(&process, &QProcess::finished, this, &Services::unavailable);
    }

    Q_INVOKABLE void start() {
        const auto script = directory.filePath("services.mjs");
        if (!directory.isValid() || !QFile::copy(":/services.mjs", script)) {
            emit unavailable();
            return;
        }
        process.setWorkingDirectory(directory.path());
        process.start("bun", {"--no-install", "--no-env-file", script, QCoreApplication::applicationFilePath()});
    }
    Q_INVOKABLE void send(QJsonObject message) {
        if (process.state() != QProcess::NotRunning)
            process.write(QJsonDocument(message).toJson(QJsonDocument::Compact) + '\n');
    }
    Q_INVOKABLE void copy(const QString &text) { QGuiApplication::clipboard()->setText(text); }
    Q_INVOKABLE QString png(QQuickItemGrabResult *grab) {
        return grab ? encode(grab->image()) : QString{};
    }
    Q_INVOKABLE QString portrait(const QString &data, int minEdge, int maxEdge, int storedEdge) {
        QBuffer source;
        source.setData(QByteArray::fromBase64(data.toLatin1()));
        source.open(QIODevice::ReadOnly);
        QImageReader reader(&source);
        const auto format = reader.format();
        if (format != "png" && format != "jpeg" && format != "webp") return {};
        const auto size = reader.size();
        if (qMin(size.width(), size.height()) < minEdge || qMax(size.width(), size.height()) > maxEdge ||
            reader.imageCount() > 1) return {};
        reader.setAutoTransform(true);
        if (qMax(size.width(), size.height()) > storedEdge)
            reader.setScaledSize(size.scaled(storedEdge, storedEdge, Qt::KeepAspectRatio));
        return encode(reader.read());
    }
  private:
    static QString encode(const QImage &image) {
        QBuffer buffer;
        buffer.open(QIODevice::WriteOnly);
        if (image.isNull() || !image.save(&buffer, "PNG")) return {};
        return QString::fromLatin1(buffer.data().toBase64());
    }
  public:
    ~Services() override {
        process.disconnect(this);
        process.closeWriteChannel();
        if (process.state() != QProcess::NotRunning && !process.waitForFinished(1200)) {
            process.kill();
            process.waitForFinished();
        }
    }
  signals:
    void received(QString event, QVariant value);
    void unavailable();
};
