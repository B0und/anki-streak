package org.example.focusdemo;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** No permissions or real player data. UiAutomation can suppress other services.
 * Start the next window after the setup session exits, while still foreground. */
public class Game extends Activity {
    private final Runnable play = () -> startActivity(new Intent(this, Round.class));
    private LinearLayout layout;

    private void label(String text, int size) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(size);
        view.setGravity(Gravity.CENTER);
        view.setTextColor(0xffe6f4ff);
        layout.addView(view);
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(0xff162441);
        setContentView(layout);
        label(getApplicationInfo().loadLabel(getPackageManager()).toString(), 32);
        label("Anki Lock · Test fixture", 16);
        if (this instanceof Round) {
            label("Round ready", 24);
        } else {
            Button start = new Button(this);
            start.setText("Start round in 8 seconds");
            start.setAllCaps(false);
            start.setOnClickListener(v -> {
                start.setEnabled(false);
                start.setText("Round starting…");
                layout.postDelayed(play, 8000);
            });
            layout.addView(start);
        }
    }

    @Override protected void onPause() {
        layout.removeCallbacks(play);
        super.onPause();
    }

    public static final class Round extends Game {}
}
