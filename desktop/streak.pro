QT += quick quickcontrols2 concurrent network dbus
CONFIG += c++17
TARGET = anki-streak
SOURCES = main.cpp anki.cpp
HEADERS = Services.h
RESOURCES = $$OUT_PWD/desktop.qrc
LIBS += $$PWD/../target/release/libstreak_native.a -ldl -lpthread
PRE_TARGETDEPS += $$PWD/../target/release/libstreak_native.a
