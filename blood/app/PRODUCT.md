# Anki Streak on the Linux desktop

Anki learners can check their review count, goals and streak while working in
other windows. The pinned widget and the app use the same Anki data, profile
and study-day boundary. A saved result is marked as saved. Example counts only
appear in the layout picker when a collection is unavailable.

## Choose a widget

Open **Widget**, choose **Compact** or **Tall**, then open **Layout**. Each size
remembers its own layout. Turn on **Show on desktop** to pin it. Click to open
Anki Streak, drag to move, or pull a corner to resize. **Lock position** keeps
the widget in place. Pinning requires a Wayland compositor with layer-shell.
Automatic placement uses the upper right unless the theme puts desktop icons
there. The four layouts below then use the upper left. Dragging the widget to
a spot overrides automatic placement until you reset its position.

| Layout | What it shows |
| --- | --- |
| Omarchy · History | Today's reviews and up to 17 weeks of activity. The outlined square marks today. |
| Omarchy · Goals | Progress toward the review and new-card targets. Taller panels add the streak goal. |
| Omarchy · Week | Seven days of reviews ending today. The flame marks the streak in narrow panels. |
| Iris | The eye follows the pointer over the widget. The illuminated ring fills toward today's review target. |

The Omarchy layouts follow the active shell theme while the app runs. They
read its colors, font, popup settings and borders locally. They never run
a theme script or change the desktop. On an Omarchy first run, both sizes
start with History. Existing layout and portrait choices remain
intact. Without a readable theme, the panels use a built-in palette.

Iris keeps its own colors. It settles after a short scan and wakes on pointer
movement or a change to the goal ring. Turn off **Animate Iris** for a still
lens. Omarchy's reduced-motion setting takes precedence.

## Виджет на рабочем столе

Откройте **Виджет**, выберите **Компактный** или **Высокий** и нажмите
**Макет**. Для каждого размера сохраняется свой макет. Включите **На рабочем
столе**. Щелчок по виджету открывает Anki Streak. Перетяните виджет, чтобы
переместить его, или потяните за угол, чтобы изменить размер. Чтобы оставить
виджет на месте, включите **Закрепить положение**.

По умолчанию виджет появляется справа вверху. Если в теме Omarchy справа
размещены значки, четыре новых макета занимают левый верхний угол. Чтобы
выбрать место вручную, перетащите виджет. Сброс положения вернёт
автоматическое размещение.

**История** показывает повторы за сегодня и до 17 недель занятий. **Цели**
показывают прогресс по повторам и новым картам. **Неделя** показывает
последние семь дней, включая сегодня. На узком виджете огонёк отмечает
серию дней подряд. Все три макета автоматически подстраиваются под тему
Omarchy. **Ирис** сохраняет свои цвета и следит за указателем в пределах
виджета. Кольцо показывает прогресс по повторам за сегодня. Чтобы глаз
оставался неподвижным, выключите **Анимация ириса**.

[Open the gallery from a local checkout](../../docs/omarchy/index.html)
or [watch Iris follow the pointer](../../docs/omarchy/iris.mp4).
