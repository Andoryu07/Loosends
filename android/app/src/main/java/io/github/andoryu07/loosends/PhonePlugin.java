package io.github.andoryu07.loosends;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "Phone",
    permissions = { @Permission(alias = "network", strings = { "android.permission.ACCESS_LOCAL_NETWORK" }) }
)
public class PhonePlugin extends Plugin {

    private String shared = "";

    @Override
    public void load() {
        take(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (take(intent)) notifyListeners("shared", new JSObject());
    }

    private boolean take(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return false;
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (text == null || text.length() == 0) return false;
        shared = text.toString();
        // Otherwise the same text would come back when the screen is rebuilt.
        intent.setAction(Intent.ACTION_MAIN);
        return true;
    }

    @PluginMethod
    public void shared(PluginCall call) {
        call.resolve(new JSObject().put("text", shared));
        shared = "";
    }

    @PluginMethod
    public void name(PluginCall call) {
        String name = Settings.Global.getString(getContext().getContentResolver(), Settings.Global.DEVICE_NAME);
        call.resolve(new JSObject().put("name", name == null || name.isEmpty() ? Build.MODEL : name));
    }

    @PluginMethod
    public void askNetwork(PluginCall call) {
        if (Build.VERSION.SDK_INT < 37 || getPermissionState("network") == PermissionState.GRANTED) {
            call.resolve(new JSObject().put("granted", true));
        } else {
            requestPermissionForAlias("network", call, "networkAnswered");
        }
    }

    @PermissionCallback
    private void networkAnswered(PluginCall call) {
        call.resolve(new JSObject().put("granted", getPermissionState("network") == PermissionState.GRANTED));
    }
}
