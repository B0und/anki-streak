# Share a widget

Open **Widget → Share widget** on Android or Linux. **Pictures** makes a PNG. **Design exchange** lets someone use your layout and artwork in their own widget.

## Pictures and drafts

1. Choose **Widget** for a clean snapshot of the selected size. The app renders just the widget, including background transparency. No launcher, desktop or editing controls appear. The PNG uses the selected widget’s logical size, screen density and bitmap limit. Its actual pixel dimensions appear below the preview.
2. Start with **Sample stats**. To show real numbers, choose **Use my widget stats**, **Show my last 7 days** or **Show my streak**. Read the preview before copying. The widget can show averages, a weekly activity row or goal counts depending on your layout. Changing the picture or leaving the editor clears that choice.
3. Choose **Copy image** to paste the PNG or **Save PNG** to keep a local file. On Android, a copied image is a temporary read grant. The clipboard and apps you choose can keep their own copies.
4. Choose **Review before sharing** on Android or **Review draft for X** on Linux. Check the caption, toggle the download link and optionally include a built-in design code. **Alt text** gives you a separate description to paste into an image description field.
5. On Android, **Open X** offers the image and caption to the installed X app. If X cannot open, choose an app in the system sheet. Some destinations ignore the text. **Other apps** goes straight to the sheet. On Linux, **Copy image and open X** sends the caption to the web composer and puts the image on the clipboard. Paste it into the draft. Check both parts and decide whether to post in the destination app.

### Choose a picture

| Picture | What it shows |
| --- | --- |
| Widget | The widget at your chosen size, without a footer |
| Before & after | Two sample study states using the selected layout. A static picture stays the same. |
| Two sizes | Compact and tall examples resolved from the active rules for the same sample day |
| Week | Seven daily review counts and their sum |
| Streak | A character portrait and consecutive day count |
| Challenge | An invitation to study at least one card per day for 7, 14 or 30 days |

Posters come in wide (1200 × 630), square (1080 × 1080) and story (1080 × 1920) formats. Sample posters label their figures. The clean widget snapshot preserves the widget itself, so its sample label appears in the editor and suggested caption only.

## Design exchange

**Send a design.** Save a new `.ankistyle` file or use Android’s **Share file**. An individual assignment exports the selected style on its own. Otherwise the file includes the active default, exact sizes, ranges and automatic choices. It carries the colors, transparency, literal text and referenced pictures and glyph masks. Check full images, including anything outside the crop. Character layers and built-in fallbacks can require both original poses. The review lists each included pair. If only the palette is needed, the character’s portraits stay local. Unassigned gallery entries stay local too. Only built-ins without extra assignments can travel as short codes. See [Portable widget designs](portable-widget-designs.md) for a desktop-to-phone walkthrough.

**Try a style.** Choose **Open .ankistyle**, or paste a code and choose **Preview code**. Review the sample. **Add to collection** saves the styles for later. To change one widget, choose **Widget**, check the target and use **Next style** or **Next widget** as needed. Only **Setup → Replace setup** changes all the assignments. Use **Next size** in that mode to check the rules. **Cancel** discards the preview. Imported artwork and designs have neutral names. Review history, account, goals, position and pinned status stay local.

A design code is case sensitive. It identifies built-in visual choices and grants no account access.

No sharing server is involved in making the PNG, file or code. Artwork can contain private information. Check each image and only share art you have permission to distribute. A document provider, clipboard manager, browser or destination app may keep the data you give it. See [the file format and limits](ankistyle.md).

## Как поделиться виджетом

Откройте **Виджет → Поделиться виджетом**. В разделе **Картинки** можно скопировать виджет или сохранить PNG. По умолчанию в нём пример данных. Чтобы показать свои показатели, включите их отдельно для виджета, недели или серии. Проверьте числа и рисунок перед отправкой.

Для публикации подойдут и два настроения персонажа, сравнение размеров или приглашение заниматься 7, 14 или 30 дней. Выберите широкий формат, квадрат или историю. На Android нажмите **Проверить перед отправкой**, на Linux — **Черновик для X**. Проверьте подпись, ссылку на приложение и код оформления. Во вкладке **Описание** можно скопировать текст для тех, кто пользуется экранным диктором.

На Android выберите X или другое приложение и проверьте, осталась ли подпись. На Linux вставьте скопированную картинку в черновик X. Решение о публикации остаётся за вами.

В разделе **Обмен дизайнами** сохраните файл `.ankistyle` или скопируйте код встроенного оформления без дополнительных правил. Если виджету назначен отдельный стиль, в файл попадёт только он. Иначе сохранятся основной стиль и правила размеров. Рисунки передаются целиком вместе с текстом и масками шрифтов. Если персонаж нужен для слоя или встроенного макета, передаются оба его портрета. Если нужны только цвета, портреты остаются на устройстве. Проверьте, нет ли личных данных даже в скрытых слоях. Получатель открывает файл или вставляет код, проверяет пример и выбирает **Коллекция**, **Виджет** или **Замена**. По умолчанию стиль добавляется в коллекцию, а виджеты остаются без изменений. Положение виджета, цели и история занятий сохранятся.

## Platform notes

- On Wayland, install `wl-clipboard` with `wl-copy --sensitive` support. On X11, use `xclip`. Linux uses KDialog or Zenity for local documents and `xdg-open` for a reviewed X draft. Choose a new filename when saving. An existing file is never replaced by the Linux adapter.
- Android keeps at most six temporary clipboard or share files and refuses new reads after one hour. Replacing entries can expire them earlier. Save a PNG or design if it should last longer.

## Verification and captures

Run the following from the repository root with the pinned Blood toolchain. The Linux build expects `WGPU_PREFIX` to point to unpacked wgpu-native v29 headers and libraries if they are outside `/usr/local`.

```sh
blood check --frozen
blood lint --frozen
blood test --frozen blood/shared blood/verification blood/server/lifecycle_tests.blood --timeout 120
bash blood/linux/build.sh
blood test --frozen blood/app blood/linux --timeout 120
bash blood/linux/build.sh --verify-sharing
mkdir -p target/studio/jtests
javac --release 17 -Xlint:all -Werror -d target/studio/jtests \
    blood/android/java/com/ankistreak/blood/StudioFiles.java \
    blood/android/test/com/ankistreak/blood/StudioFilesTest.java
java -cp target/studio/jtests com.ankistreak.blood.StudioFilesTest
```

The [standalone capture entry](../blood/app/studio_capture.blood) uses a synthetic AnkiDroid response sequence and the native Linux headless renderer. It compares all nine widget layout and size combinations in two states with the exported PNG bytes. Its samples and original pixel-art seedling are isolated from the installed application. The gallery is written to `target/studio/gallery`.

The [Android journey](../.maestro/blood-sharing.yaml) uses an English disposable debug fixture. It uses the selected layout and changes the fixture clipboard. Set `MAESTRO_REVIEWED` to the number of cards already answered, which defaults to 11. It stops before any share destination. The [screenshots](screenshots/sharing/) with the `android-` prefix show a disposable emulator with a synthetic custom character. The remaining captures come from the Linux headless entry using the repository’s bundled art and synthetic data.
