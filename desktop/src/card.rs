use gtk4::cairo::{Context, Filter};
use gtk4::gdk::prelude::GdkCairoContextExt;
use gtk4::gdk_pixbuf::Pixbuf;
use gtk4::pango;
use serde_json::Value;

#[derive(Clone, Copy)]
struct Rgba {
    r: f64,
    g: f64,
    b: f64,
    a: f64,
}

#[derive(Clone, Copy)]
struct TextExtents {
    ink_x: f64,
    ink_top: f64,
    baseline: f64,
    width: f64,
    height: f64,
}

fn get_path<'a>(value: &'a Value, path: &[&str]) -> Option<&'a Value> {
    let mut current = value;
    for key in path {
        current = current.get(*key)?;
    }
    Some(current)
}

fn as_number(value: Option<&Value>) -> Option<f64> {
    match value? {
        Value::Number(number) => number.as_f64(),
        Value::String(text) => text.trim().parse::<f64>().ok(),
        Value::Bool(flag) => Some(if *flag { 1.0 } else { 0.0 }),
        _ => None,
    }
}

fn as_bool(value: Option<&Value>) -> bool {
    match value {
        Some(Value::Bool(flag)) => *flag,
        Some(Value::String(text)) => text == "true",
        Some(Value::Number(number)) => number.as_f64().is_some_and(|n| n != 0.0),
        _ => false,
    }
}

fn js_string(value: &Value) -> String {
    match value {
        Value::Null => "null".to_owned(),
        Value::Bool(flag) => flag.to_string(),
        Value::Number(number) => number.to_string(),
        Value::String(text) => text.clone(),
        other => other.to_string(),
    }
}

fn field_text(value: &Value, key: &str) -> String {
    value
        .get(key)
        .map(js_string)
        .unwrap_or_else(|| "undefined".to_owned())
}

fn label<'a>(labels: &'a Value, key: &str) -> &'a str {
    labels.get(key).and_then(Value::as_str).unwrap_or("")
}

fn parse_hex(text: &str) -> Option<Rgba> {
    let trimmed = text.trim();
    let hex = trimmed.strip_prefix('#').unwrap_or(trimmed);
    let bytes = hex.as_bytes();
    let digit = |byte: u8| -> Option<u8> {
        match byte {
            b'0'..=b'9' => Some(byte - b'0'),
            b'a'..=b'f' => Some(byte - b'a' + 10),
            b'A'..=b'F' => Some(byte - b'A' + 10),
            _ => None,
        }
    };
    let mut channels = [0_u8, 0, 0, 255];
    match bytes.len() {
        3 | 4 => {
            for (index, byte) in bytes.iter().copied().enumerate() {
                channels[index] = digit(byte)? * 17;
            }
        }
        6 | 8 => {
            for index in 0..bytes.len() / 2 {
                let high = digit(bytes[index * 2])?;
                let low = digit(bytes[index * 2 + 1])?;
                channels[index] = high * 16 + low;
            }
        }
        _ => return None,
    }
    Some(Rgba {
        r: f64::from(channels[0]) / 255.0,
        g: f64::from(channels[1]) / 255.0,
        b: f64::from(channels[2]) / 255.0,
        a: f64::from(channels[3]) / 255.0,
    })
}

fn theme_color(theme: &Value, fallback: &Value, path: &[&str]) -> Rgba {
    get_path(theme, path)
        .and_then(Value::as_str)
        .and_then(parse_hex)
        .or_else(|| {
            get_path(fallback, path)
                .and_then(Value::as_str)
                .and_then(parse_hex)
        })
        .unwrap_or(Rgba {
            r: 1.0,
            g: 1.0,
            b: 1.0,
            a: 1.0,
        })
}

fn set_color(cr: &Context, color: Rgba, alpha: f64) {
    cr.set_source_rgba(color.r, color.g, color.b, color.a * alpha);
}

fn rounded_rect(cr: &Context, x: f64, y: f64, width: f64, height: f64, radius: f64) {
    let r = radius
        .max(0.0)
        .min(width.abs() / 2.0)
        .min(height.abs() / 2.0);
    cr.new_path();
    if r <= 0.0 {
        cr.rectangle(x, y, width, height);
        return;
    }
    let half_pi = std::f64::consts::FRAC_PI_2;
    let pi = std::f64::consts::PI;
    cr.move_to(x + r, y);
    cr.line_to(x + width - r, y);
    cr.arc(x + width - r, y + r, r, -half_pi, 0.0);
    cr.line_to(x + width, y + height - r);
    cr.arc(x + width - r, y + height - r, r, 0.0, half_pi);
    cr.line_to(x + r, y + height);
    cr.arc(x + r, y + height - r, r, half_pi, pi);
    cr.line_to(x, y + r);
    cr.arc(x + r, y + r, r, pi, pi + half_pi);
    cr.close_path();
}

fn make_layout(cr: &Context, text: &str, size: f64, bold: bool) -> pango::Layout {
    let layout = pangocairo::functions::create_layout(cr);
    let mut desc = pango::FontDescription::new();
    desc.set_family("Roboto");
    desc.set_weight(if bold {
        pango::Weight::Bold
    } else {
        pango::Weight::Normal
    });
    desc.set_absolute_size(size.max(0.01) * f64::from(pango::SCALE));
    layout.set_font_description(Some(&desc));
    layout.set_text(text);
    pangocairo::functions::update_layout(cr, &layout);
    layout
}

fn measure(layout: &pango::Layout) -> TextExtents {
    let (ink, logical) = layout.extents();
    let scale = f64::from(pango::SCALE);
    TextExtents {
        ink_x: f64::from(ink.x()) / scale,
        ink_top: f64::from(ink.y()) / scale,
        baseline: f64::from(layout.baseline()) / scale,
        width: f64::from(logical.width()) / scale,
        height: f64::from(logical.height()) / scale,
    }
}

fn effective_size(
    cr: &Context,
    text: &str,
    size: f64,
    bold: bool,
    max_width: f64,
    requested_width: f64,
) -> f64 {
    if text.is_empty() || size <= 0.0 {
        return size;
    }
    let min_size = size.min(8.0);
    if max_width <= 0.0 {
        return min_size;
    }
    if requested_width <= max_width || requested_width <= 0.0 {
        return size;
    }
    let mut fitted = (size * max_width / requested_width).clamp(min_size, size);
    for _ in 0..2 {
        if fitted <= min_size {
            break;
        }
        let probe = make_layout(cr, text, fitted, bold);
        let width = measure(&probe).width;
        if width <= max_width || width <= 0.0 {
            break;
        }
        fitted = (fitted * max_width / width).clamp(min_size, size);
    }
    fitted
}

fn paint_layout(cr: &Context, layout: &pango::Layout, x: f64, y: f64, color: Rgba, alpha: f64) {
    let _ = cr.save();
    set_color(cr, color, alpha);
    cr.move_to(x, y);
    pangocairo::functions::show_layout(cr, layout);
    let _ = cr.restore();
}

fn draw_portrait(
    cr: &Context,
    pixbuf: &Pixbuf,
    box_x: f64,
    box_y: f64,
    box_width: f64,
    box_height: f64,
) {
    if box_width <= 0.0 || box_height <= 0.0 {
        return;
    }
    let pixel_width = f64::from(pixbuf.width());
    let pixel_height = f64::from(pixbuf.height());
    if pixel_width <= 0.0 || pixel_height <= 0.0 {
        return;
    }
    let scale = (box_width / pixel_width).min(box_height / pixel_height);
    let draw_width = pixel_width * scale;
    let draw_height = pixel_height * scale;
    let x = box_x + box_width - draw_width;
    let y = box_y + box_height - draw_height;
    let _ = cr.save();
    cr.translate(x, y);
    cr.scale(scale, scale);
    cr.set_source_pixbuf(pixbuf, 0.0, 0.0);
    let pattern = cr.source();
    pattern.set_filter(Filter::Good);
    cr.rectangle(0.0, 0.0, pixel_width, pixel_height);
    let _ = cr.fill();
    let _ = cr.restore();
}

/// Draws a StudyCard within the rectangle beginning at (0, 0) with the given
/// logical width and height. All geometry scales from the Android reference
/// card sizes, matching `desktop/StudyCard.qml`.
pub fn draw(cr: &Context, width: f64, height: f64, prefs: &Value, study: &Value) {
    if !(width.is_finite() && height.is_finite()) || width <= 0.0 || height <= 0.0 {
        return;
    }

    let catalog = crate::catalog();
    let labels=crate::labels_for(prefs["language"].as_str());
    let null = Value::Null;
    let metrics = catalog.get("widgetLayout").unwrap_or(&null);
    let themes = catalog.get("themes").unwrap_or(&null);
    let characters = catalog.get("characters").unwrap_or(&null);
    let m = |key: &str| metrics.get(key).and_then(Value::as_f64).unwrap_or(0.0);

    let tall = as_bool(prefs.get("tall"));
    let layout = prefs
        .get(if tall { "tallLayout" } else { "compactLayout" })
        .and_then(Value::as_str)
        .unwrap_or("current");
    let ready = study.get("kind").and_then(Value::as_str) == Some("ready");
    let pulse = layout == "studyPulse";
    let quests = layout == "dailyQuests";
    let first = layout == "first";
    let week = ready && tall && layout == "current";
    let happy = prefs["happy"].as_bool().unwrap_or(ready && as_number(study.get("today")).unwrap_or(0.0) > 0.0);
    let transparency = as_number(prefs.get("transparency")).unwrap_or(0.0);

    let character = prefs
        .get("character")
        .and_then(Value::as_str)
        .unwrap_or("miku");
    let portrait_entry = characters
        .get(character)
        .filter(|entry| entry.is_object())
        .or_else(|| characters.get("miku"));
    let palette_key = prefs
        .get("palette")
        .and_then(Value::as_str)
        .filter(|key| themes.get(*key).is_some_and(Value::is_object))
        .or_else(|| {
            portrait_entry
                .and_then(|entry| entry.get("palette"))
                .and_then(Value::as_str)
        })
        .unwrap_or(character);
    let miku_theme = themes.get("miku").unwrap_or(&null);
    let theme = themes
        .get(palette_key)
        .filter(|entry| entry.is_object())
        .or_else(|| themes.get("miku"))
        .unwrap_or(&null);

    let card_color = if pulse {
        theme_color(theme, miku_theme, &["pulse", "surface"])
    } else {
        theme_color(theme, miku_theme, &["card"])
    };
    let pulse_footer_color = theme_color(theme, miku_theme, &["pulse", "footer"]);
    let accent = theme_color(theme, miku_theme, &["accent"]);
    let ink = if pulse {
        theme_color(theme, miku_theme, &["pulse", "hero"])
    } else {
        accent
    };
    let pulse_value = theme_color(theme, miku_theme, &["pulse", "value"]);
    let pulse_label_color = theme_color(theme, miku_theme, &["pulse", "label"]);
    let muted = parse_hex("#bdb5ab").unwrap_or(Rgba {
        r: 0.74,
        g: 0.71,
        b: 0.67,
        a: 1.0,
    });
    let count_color = if pulse {
        ink
    } else {
        parse_hex("#fffdf8").unwrap_or(Rgba {
            r: 1.0,
            g: 0.99,
            b: 0.97,
            a: 1.0,
        })
    };
    let today_label_color = parse_hex("#d4ccc0").unwrap_or(muted);

    let unit = if tall {
        (width / 356.0).min(height / 210.0)
    } else {
        (width / 304.0).min(height / 132.0)
    };
    let inset = m("cardMargin") * unit;
    let footer = (if pulse {
        40.0
    } else if week {
        m("weekFooterHeight")
    } else if quests && tall && ready {
        m("questFooterHeight")
    } else {
        0.0
    }) * unit;
    let body_height = height - footer;
    let radius = m("cardRadius") * unit;

    let _ = cr.save();
    rounded_rect(cr, 0.0, 0.0, width, height, radius);
    cr.clip();

    let background_alpha = (1.0 - transparency / 100.0).clamp(0.0, 1.0);
    if background_alpha > 0.0 {
        let paint_background = |alpha: f64| {
            set_color(cr, card_color, alpha);
            let _ = cr.paint();
            if pulse && footer > 0.0 {
                set_color(cr, pulse_footer_color, alpha);
                cr.rectangle(0.0, body_height, width, footer);
                let _ = cr.fill();
            }
        };
        if background_alpha < 1.0 {
            cr.push_group();
            paint_background(1.0);
            if cr.pop_group_to_source().is_ok() {
                let _ = cr.paint_with_alpha(background_alpha);
            }
        } else {
            paint_background(1.0);
        }
    }

    let portrait = crate::portrait(character, happy).or_else(|| {
        if character != "miku" {
            crate::portrait("miku", happy)
        } else {
            None
        }
    });
    if let Some(pixbuf) = portrait {
        let image_width = if week {
            (width - 2.0 * inset - m("weekPortraitGap") * unit) * (1.0 - m("weekWidthFactor"))
        } else {
            width * m("compactImageWidthFactor") - m("portraitFitInset") * unit
        };
        let image_height = body_height - m("imageHeightInset") * unit;
        let right_margin = if week {
            inset
        } else {
            m("portraitEndPadding") * unit
        };
        let box_x = width - right_margin - image_width;
        let box_y = body_height - image_height;
        draw_portrait(cr, &pixbuf, box_x, box_y, image_width, image_height);
    }

    let summary_mode = if quests {
        "quests"
    } else if first {
        "first"
    } else if pulse {
        "pulse"
    } else if week {
        "week"
    } else {
        "default"
    };
    let summary = labels
        .get("summary")
        .and_then(|summaries| summaries.get(summary_mode))
        .or_else(|| {
            labels
                .get("summary")
                .and_then(|summaries| summaries.get("default"))
        })
        .unwrap_or(&null);
    let summary_caption = summary.get("caption").and_then(Value::as_str).unwrap_or("");
    let summary_secondary = summary
        .get("secondary")
        .and_then(Value::as_str)
        .unwrap_or("");

    let today_text = field_text(study, "today");
    let new_today_text = field_text(study, "newToday");
    let streak_text = field_text(study, "streak");
    let completed_text = study
        .get("progress")
        .and_then(|progress| progress.get("completed"))
        .map(js_string)
        .unwrap_or_else(|| "undefined".to_owned());
    let count_text = if !ready {
        "–".to_owned()
    } else if quests {
        format!("{completed_text}/4")
    } else if first {
        streak_text.clone()
    } else {
        today_text.clone()
    };
    let caption_text = if ready {
        summary_caption.to_owned()
    } else if study.get("kind").and_then(Value::as_str) == Some("loading") {
        label(labels, "refreshing").to_owned()
    } else {
        "AnkiConnect".to_owned()
    };
    let detail_text = if ready {
        summary_secondary
            .replace("{today}", &today_text)
            .replace("{streak}", &streak_text)
    } else if let Some(streak) = study.get("streak") {
        label(labels, "widgetStreak").replace("{count}", &js_string(streak))
    } else {
        String::new()
    };

    let parent_x = inset;
    let parent_width = width * (1.0 - m("compactImageWidthFactor")) - inset;
    let parent_height = body_height;
    let count_requested = ((if tall {
        m("numberMaxTall")
    } else {
        m("numberMaxCompact")
    }) * unit)
        .min(
            parent_height
                * if pulse {
                    m("pulseFontHeightFactor")
                } else {
                    m("valueHeightFactor")
                },
        )
        .max(0.0);
    let caption_requested = m("labelSize") * unit;
    let detail_requested = m("secondarySize") * unit;

    let count_req_layout = make_layout(cr, &count_text, count_requested, true);
    let count_req = measure(&count_req_layout);
    let caption_req_layout = make_layout(cr, &caption_text, caption_requested, false);
    let caption_req = measure(&caption_req_layout);

    let detail_visible = !pulse && !detail_text.is_empty();
    let detail_req_layout = if detail_visible {
        Some(make_layout(cr, &detail_text, detail_requested, true))
    } else {
        None
    };
    let detail_req = detail_req_layout.as_ref().map(measure);
    let detail_size = if detail_visible {
        effective_size(
            cr,
            &detail_text,
            detail_requested,
            true,
            parent_width,
            detail_req.map(|extents| extents.width).unwrap_or(0.0),
        )
    } else {
        detail_requested
    };
    let detail_layout = if detail_visible {
        if (detail_size - detail_requested).abs() > 0.0001 {
            Some(make_layout(cr, &detail_text, detail_size, true))
        } else {
            detail_req_layout
        }
    } else {
        None
    };
    let detail_height = detail_layout
        .as_ref()
        .map(|layout| measure(layout).height)
        .unwrap_or(0.0);

    let group_height = count_requested + caption_requested * m("captionHeightFactor");
    let detail_block = if detail_visible {
        detail_height
            + if week {
                m("weekGap")
            } else {
                m("secondaryTop")
            } * unit
    } else {
        0.0
    };
    let count_y = (parent_height - group_height - detail_block) / 2.0
        - if week { m("weekAreaGap") * unit } else { 0.0 };
    let caption_y =
        count_y + count_req.baseline + (count_requested * 0.11).round() - caption_req.ink_top;
    let detail_y = if week {
        parent_height - detail_height - m("weekGap") * unit
    } else {
        count_y + group_height + m("secondaryTop") * unit
    };

    let count_size = effective_size(
        cr,
        &count_text,
        count_requested,
        true,
        parent_width,
        count_req.width,
    );
    let count_layout = if (count_size - count_requested).abs() > 0.0001 {
        make_layout(cr, &count_text, count_size, true)
    } else {
        count_req_layout
    };
    paint_layout(
        cr,
        &count_layout,
        parent_x - count_req.ink_x,
        count_y,
        count_color,
        1.0,
    );

    let caption_size = effective_size(
        cr,
        &caption_text,
        caption_requested,
        false,
        parent_width,
        caption_req.width,
    );
    let caption_layout = if (caption_size - caption_requested).abs() > 0.0001 {
        make_layout(cr, &caption_text, caption_size, false)
    } else {
        caption_req_layout
    };
    paint_layout(
        cr,
        &caption_layout,
        parent_x - caption_req.ink_x,
        caption_y,
        muted,
        1.0,
    );

    if let (Some(layout), Some(extents)) = (detail_layout.as_ref(), detail_req) {
        paint_layout(cr, layout, parent_x - extents.ink_x, detail_y, ink, 1.0);
    }

    if week {
        set_color(cr, ink, m("weekDividerOpacity"));
        cr.rectangle(0.0, body_height, width, unit);
        let _ = cr.fill();

        let row_x = inset;
        let row_y = body_height + (1.0 + m("weekRowTop")) * unit;
        let row_width = width - 2.0 * row_x;
        let spacing = m("weekBarGap") * unit;
        let column_width = (row_width - 6.0 * spacing) / 7.0;
        let weekdays = labels.get("weekdays").and_then(Value::as_array);
        let history = study.get("history");
        let today_row = history
            .and_then(|item| as_number(item.get("todayRow")))
            .map(|value| value.round() as i64)
            .unwrap_or(-1);
        let empty_counts: Vec<Value> = Vec::new();
        let counts = history
            .and_then(|item| item.get("counts"))
            .and_then(Value::as_array)
            .unwrap_or(&empty_counts);
        let today_count = as_number(study.get("today")).unwrap_or(0.0);
        let bar_height = m("weekBarHeight") * unit;
        let week_label_size = m("weekLabelSize") * unit;
        for index in 0..7 {
            let ago = today_row - index as i64;
            let reviewed = if ago == 0 {
                today_count > 0.0
            } else if ago > 0 {
                let count_index = counts.len() as i64 - ago - 1;
                count_index >= 0
                    && (count_index as usize) < counts.len()
                    && as_number(counts.get(count_index as usize)).unwrap_or(0.0) > 0.0
            } else {
                false
            };
            let column_x = row_x + index as f64 * (column_width + spacing);
            if ago == 0 && !reviewed {
                let _ = cr.save();
                set_color(cr, ink, 1.0);
                cr.set_line_width(1.0);
                cr.rectangle(
                    column_x + 0.5,
                    row_y + 0.5,
                    (column_width - 1.0).max(0.0),
                    (bar_height - 1.0).max(0.0),
                );
                let _ = cr.stroke();
                let _ = cr.restore();
            } else {
                let alpha = if ago < 0 {
                    m("weekFutureAlpha") / 255.0
                } else if reviewed || ago == 0 {
                    1.0
                } else {
                    m("weekMissedAlpha") / 255.0
                };
                set_color(cr, ink, alpha);
                cr.rectangle(column_x, row_y, column_width, bar_height);
                let _ = cr.fill();
            }
            let weekday = weekdays
                .and_then(|items| items.get(index as usize))
                .and_then(Value::as_str)
                .unwrap_or("");
            let day_layout = make_layout(cr, weekday, week_label_size, ago == 0);
            let day_extents = measure(&day_layout);
            let day_x = column_x + (column_width - day_extents.width) / 2.0;
            let day_y = row_y + bar_height + m("weekLabelTop") * unit;
            paint_layout(
                cr,
                &day_layout,
                day_x,
                day_y,
                if ago == 0 { today_label_color } else { muted },
                1.0,
            );
        }
    }

    if quests && tall && ready {
        let default_review = get_path(catalog, &["dailyGoals", "reviewTarget"])
            .cloned()
            .unwrap_or(Value::String("20".to_owned()));
        let default_new = get_path(catalog, &["dailyGoals", "newTarget"])
            .cloned()
            .unwrap_or(Value::String("5".to_owned()));
        let review_target = prefs.get("reviewTarget").unwrap_or(&default_review);
        let new_target = prefs.get("newTarget").unwrap_or(&default_new);
        let quest_texts = [
            format!(
                "{}  {} / {}",
                label(labels, "shortReviews"),
                today_text,
                js_string(review_target)
            ),
            format!(
                "{}  {} / {}",
                label(labels, "newCards"),
                new_today_text,
                js_string(new_target)
            ),
        ];
        let quest_size = m("questFont") * unit;
        let quest_layouts = [
            make_layout(cr, &quest_texts[0], quest_size, false),
            make_layout(cr, &quest_texts[1], quest_size, false),
        ];
        let quest_extents = [measure(&quest_layouts[0]), measure(&quest_layouts[1])];
        let row_height = quest_extents[0].height.max(quest_extents[1].height);
        let row_y = height - footer / 2.0 - row_height / 2.0;
        let item_width = width / 2.0;
        for (index, layout) in quest_layouts.iter().enumerate() {
            let center_x = (index as f64 + 0.5) * item_width;
            let x = center_x - quest_extents[index].width / 2.0;
            paint_layout(cr, layout, x, row_y, ink, 1.0);
        }
    }

    if pulse {
        let pulse_labels = labels.get("pulseLabels").and_then(Value::as_array);
        let pulse_values = if ready {
            [
                field_text(study, "streak"),
                field_text(study, "dailyReviewed"),
                field_text(study, "dailyLearned"),
            ]
        } else {
            ["–".to_owned(), "–".to_owned(), "–".to_owned()]
        };
        let number_size = m("pulseNumberMax") * unit;
        let pulse_label_size = m("pulseLabelMax") * unit;
        let mut columns = Vec::new();
        for index in 0..3 {
            let caption = pulse_labels
                .and_then(|items| items.get(index))
                .and_then(Value::as_str)
                .unwrap_or("");
            let number_layout = make_layout(cr, &pulse_values[index], number_size, true);
            let label_layout = make_layout(cr, caption, pulse_label_size, false);
            let number_extents = measure(&number_layout);
            let label_extents = measure(&label_layout);
            columns.push((number_layout, label_layout, number_extents, label_extents));
        }
        let row_height = columns
            .iter()
            .map(|(_, _, number, caption)| number.height + caption.height)
            .fold(0.0_f64, f64::max);
        let row_y = height - footer / 2.0 - row_height / 2.0;
        let column_width = width / 3.0;
        for (index, (number_layout, label_layout, number_extents, label_extents)) in
            columns.iter().enumerate()
        {
            let center_x = (index as f64 + 0.5) * column_width;
            let number_x = center_x - number_extents.width / 2.0;
            paint_layout(cr, number_layout, number_x, row_y, pulse_value, 1.0);
            let label_x = center_x - label_extents.width / 2.0;
            let label_y = row_y + number_extents.height;
            paint_layout(cr, label_layout, label_x, label_y, pulse_label_color, 1.0);
        }
    }

    let _ = cr.restore();
}
