package com.freepaykorea.kidsvillage;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.Context;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 아이 잠금 (안드로이드 공식 앱 고정 / Screen pinning).
 * 기기 관리자(Device Owner) 권한 없이 Activity.startLockTask()를 부르면
 * 시스템이 "앱을 고정할까요?" 확인 창을 띄우고, 부모가 확인하면 홈·최근 앱·알림창이 막힌다.
 */
@CapacitorPlugin(name = "KidLock")
public class KidLockPlugin extends Plugin {
    private String lastMode = null;

    @PluginMethod
    public void start(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                activity.startLockTask();
                JSObject st = readStatus(activity);
                notifyIfChanged(st, true);
                call.resolve(st);
            } catch (Exception e) {
                call.reject("Failed to start lock task", e);
            }
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                JSObject before = readStatus(activity);
                if (Boolean.TRUE.equals(before.getBool("locked"))) {
                    activity.stopLockTask();
                }
                JSObject st = readStatus(activity);
                notifyIfChanged(st, true);
                call.resolve(st);
            } catch (Exception e) {
                call.reject("Failed to stop lock task", e);
            }
        });
    }

    @PluginMethod
    public void status(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            JSObject fallback = new JSObject();
            fallback.put("locked", false);
            fallback.put("mode", "none");
            call.resolve(fallback);
            return;
        }
        call.resolve(readStatus(activity));
    }

    /** MainActivity.onResume / onWindowFocusChanged에서 호출해 고정 상태 변화를 웹에 알린다. */
    public void emitCurrentStatus() {
        Activity activity = getActivity();
        if (activity == null) return;
        notifyIfChanged(readStatus(activity), false);
    }

    private void notifyIfChanged(JSObject st, boolean force) {
        String mode = st.getString("mode", "none");
        if (!force && mode.equals(lastMode)) return;
        lastMode = mode;
        notifyListeners("change", st);
    }

    private JSObject readStatus(Activity activity) {
        ActivityManager am = (ActivityManager) activity.getSystemService(Context.ACTIVITY_SERVICE);
        int state = am != null ? am.getLockTaskModeState() : ActivityManager.LOCK_TASK_MODE_NONE;
        String mode;
        if (state == ActivityManager.LOCK_TASK_MODE_LOCKED) {
            mode = "locked";
        } else if (state == ActivityManager.LOCK_TASK_MODE_PINNED) {
            mode = "pinned";
        } else {
            mode = "none";
        }
        JSObject ret = new JSObject();
        ret.put("locked", state != ActivityManager.LOCK_TASK_MODE_NONE);
        ret.put("mode", mode);
        return ret;
    }
}
