import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";
import { themeOrder, themes } from "../src/themes";

const root = resolve(import.meta.dir, "..");
const portraits = resolve(root, "modules/anki-activity/android/src/main/res/drawable-nodpi");
const out = resolve(root, "target/blood/art");
await mkdir(out, { recursive: true });
for (const name of ["LICENSE-Blood", "UNICODE-LICENSE.txt", "LICENSE-LUCIDE"]) {
  await copyFile(resolve(import.meta.dir, name), resolve(out, name));
}
for (const name of ["Roboto-Bold.ttf", "Roboto-Regular.ttf", "OFL.txt"]) {
  await copyFile(resolve(import.meta.dir, "fonts", name), resolve(out, name));
}

for (const key of themeOrder) {
  for (const name of [themes[key].waiting, themes[key].happy]) {
    const { data, info } = await sharp(resolve(portraits, name + ".webp"))
      .resize(512, 512, { fit: "inside", withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const dimensions = Buffer.alloc(8);
    dimensions.writeUInt32LE(info.width);
    dimensions.writeUInt32LE(info.height, 4);
    await writeFile(resolve(out, name + ".rgba"), Buffer.concat([dimensions, data]));
  }
}
