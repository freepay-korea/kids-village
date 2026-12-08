package com.freepaykorea.kidsvillage;

import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(KidLockPlugin.class);
        super.onCreate(savedInstanceState);
        // 아이가 보는 동안 화면이 꺼지지 않게
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    @Override
    public void onResume() {
        super.onResume();
        notifyKidLockStatus();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            hideSystemUi();
            notifyKidLockStatus();
        }
    }

    private void notifyKidLockStatus() {
        if (getBridge() == null) return;
        PluginHandle handle = getBridge().getPlugin("KidLock");
        if (handle != null && handle.getInstance() instanceof KidLockPlugin) {
            ((KidLockPlugin) handle.getInstance()).emitCurrentStatus();
        }
    }

    /** 전체화면(immersive sticky): 상태바·내비게이션 바를 숨기고, 가장자리를 쓸어도 잠깐만 나타난다 */
    private void hideSystemUi() {
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_FULLSCREEN);
    }
}
