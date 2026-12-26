package io.github.cjp0923.tradebook;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsService;
import androidx.browser.customtabs.CustomTabsServiceConnection;
import androidx.browser.customtabs.CustomTabsSession;
import androidx.browser.trusted.TrustedWebActivityIntentBuilder;

/** Only opens the journal. Authentication and file selection stay with the browser. */
public final class LauncherActivity extends Activity {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable timeout = new Runnable() {
        @Override public void run() { openBrowser(); }
    };
    private TextView status;
    private Button retry;
    private Uri url;
    private boolean waiting;
    private CustomTabsServiceConnection connection;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        showBrand();
        Uri.Builder target = Uri.parse(getString(R.string.origin)).buildUpon()
            .path("/").appendQueryParameter("app", "android");
        String action = getIntent().getAction();
        String prefix = getPackageName() + ".";
        if ((prefix + "ENTRY").equals(action)) target.appendQueryParameter("view", "entry");
        if ((prefix + "CALENDAR").equals(action)) target.appendQueryParameter("view", "calendar");
        if ((prefix + "STRATEGIES").equals(action)) target.appendQueryParameter("view", "strategies");
        url = target.build();
        startJournal();
    }

    private Intent browserIntent() {
        return new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE);
    }

    private boolean supportsTwa(String name) {
        Intent service = new Intent(CustomTabsService.ACTION_CUSTOM_TABS_CONNECTION)
            .addCategory(CustomTabsService.TRUSTED_WEB_ACTIVITY_CATEGORY).setPackage(name);
        return getPackageManager().resolveService(service, 0) != null;
    }

    private String provider() {
        ResolveInfo selected = getPackageManager().resolveActivity(browserIntent(),
            PackageManager.MATCH_DEFAULT_ONLY);
        if (selected != null && selected.activityInfo != null) {
            String preferred = selected.activityInfo.packageName;
            if (supportsTwa(preferred)) return preferred;
        }
        return supportsTwa("com.android.chrome") ? "com.android.chrome" : null;
    }

    private void startJournal() {
        status.setVisibility(View.GONE);
        retry.setVisibility(View.GONE);
        ConnectivityManager network = getSystemService(ConnectivityManager.class);
        if (network != null && network.getActiveNetwork() == null) {
            problem(R.string.offline);
            return;
        }
        waiting = true;
        try {
            String browser = provider();
            if (browser == null) {
                openBrowser();
                return;
            }
            CustomTabsServiceConnection candidate = new CustomTabsServiceConnection() {
                @Override public void onCustomTabsServiceConnected(ComponentName name, CustomTabsClient client) {
                    if (!waiting || this != connection) return;
                    try {
                        client.warmup(0);
                        CustomTabsSession session = client.newSession(null);
                        if (session != null) {
                            new TrustedWebActivityIntentBuilder(url)
                                .setToolbarColor(0xff17182e)
                                .setNavigationBarColor(0xff101121)
                                .build(session).launchTrustedWebActivity(LauncherActivity.this);
                            waiting = false;
                            finish();
                            return;
                        }
                    } catch (RuntimeException unavailable) {
                        // An outdated provider can advertise the service but reject the launch.
                    }
                    openBrowser();
                }
                @Override public void onServiceDisconnected(ComponentName name) {
                    if (this == connection) openBrowser();
                }
            };
            if (CustomTabsClient.bindCustomTabsService(this, browser, candidate)) {
                connection = candidate;
                handler.postDelayed(timeout, 3500);
            } else openBrowser();
        } catch (RuntimeException unavailable) {
            openBrowser();
        }
    }

    private void disconnect() {
        handler.removeCallbacks(timeout);
        if (connection != null) {
            unbindService(connection);
            connection = null;
        }
    }

    private void openBrowser() {
        if (!waiting) return;
        waiting = false;
        disconnect();
        try {
            startActivity(browserIntent());
            finish();
        } catch (RuntimeException unavailable) {
            problem(R.string.no_browser);
        }
    }

    @Override protected void onDestroy() {
        waiting = false;
        disconnect();
        super.onDestroy();
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private void problem(int message) {
        status.setText(message);
        status.setVisibility(View.VISIBLE);
        retry.setVisibility(View.VISIBLE);
    }

    private void showBrand() {
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setPadding(dp(26), 0, dp(26), dp(40));
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.brand);
        panel.addView(logo, dp(124), dp(124));
        TextView name = new TextView(this);
        name.setText(R.string.app_name);
        name.setTypeface(Typeface.DEFAULT_BOLD);
        name.setTextColor(0xfff6f5ff);
        name.setTextSize(29);
        name.setLetterSpacing(-.035f);
        panel.addView(name);
        status = new TextView(this);
        status.setTextColor(0xffc8c8e2);
        status.setTextSize(15);
        status.setGravity(Gravity.CENTER);
        status.setPadding(0, dp(18), 0, dp(24));
        panel.addView(status);
        retry = new Button(this);
        retry.setText(R.string.retry);
        retry.setAllCaps(false);
        retry.setTextColor(0xffffffff);
        retry.setTextSize(16);
        retry.setPadding(dp(32), 0, dp(32), 0);
        GradientDrawable tint = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
            new int[]{0xff9276ff, 0xff6741dd});
        tint.setStroke(dp(1), 0x77ffffff);
        tint.setCornerRadius(dp(28));
        retry.setBackground(tint);
        retry.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View view) { startJournal(); }
        });
        panel.addView(retry, LinearLayout.LayoutParams.WRAP_CONTENT, dp(50));
        setContentView(panel);
    }
}
