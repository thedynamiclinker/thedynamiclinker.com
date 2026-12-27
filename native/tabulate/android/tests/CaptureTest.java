package org.ld0.tabulate.test;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import org.ld0.tabulate.RemoteRenderTest;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** The emulator may return silence. Assert actual PCM delivery independently of pitch. */
public final class CaptureTest extends Instrumentation {
    private WebView page;

    @Override public void onCreate(Bundle args) { super.onCreate(args); start(); }

    private WebView find(View child) {
        if (child instanceof WebView) return (WebView)child;
        if (child instanceof ViewGroup) {
            ViewGroup group = (ViewGroup)child;
            for (int i = 0; i < group.getChildCount(); ++i) {
                WebView result = find(group.getChildAt(i));
                if (result != null) return result;
            }
        }
        return null;
    }

    // A command submitted to the initial blank document can lose its callback
    // during navigation. Wait for the packaged document on the UI thread.
    private void waitForDocument() {
        long deadline = SystemClock.elapsedRealtime() + 45000;
        String[] url = new String[1];
        int[] progress = new int[1];
        while (SystemClock.elapsedRealtime() < deadline) {
            runOnMainSync(() -> {
                url[0] = page.getUrl();
                progress[0] = page.getProgress();
            });
            if ("file:///android_asset/index.html".equals(url[0]) && progress[0] == 100) return;
            SystemClock.sleep(150);
        }
        throw new AssertionError("Document never loaded. URL " + url[0] + ", progress " + progress[0]);
    }

    private String js(String code) throws InterruptedException {
        CountDownLatch received = new CountDownLatch(1);
        String[] result = new String[1];
        runOnMainSync(() -> page.evaluateJavascript(code, value -> {
            result[0] = value;
            received.countDown();
        }));
        if (!received.await(20, TimeUnit.SECONDS)) throw new AssertionError("No response for " + code);
        return result[0];
    }

    private void await(String expression) throws InterruptedException {
        long deadline = SystemClock.elapsedRealtime() + 30000;
        while (SystemClock.elapsedRealtime() < deadline) {
            if ("true".equals(js("Boolean(" + expression + ")"))) return;
            SystemClock.sleep(150);
        }
        throw new AssertionError("Waiting for " + expression + ". Page state " +
                js("[location.href,window.checkInput,document.body.innerText.slice(0,300)]"));
    }

    // Silence from an emulator is normal and produces no score. Independently
    // verify persistent binary storage in the installed WebView's file origin.
    private void checkAudioStore() throws InterruptedException {
        js("(function(){window.audioProbe='pending';var item={length:0};" +
                "function fail(e){window.audioProbe=String(e);}" +
                "try{Originals.prepare(item,new Uint8Array([0,127,128,255]).buffer);" +
                "Originals.save(item.audioId).then(function(){" +
                " if(Originals.state(item.audioId)!=='yes') throw Error('Audio still in memory');" +
                " return Originals.read(item.audioId);" +
                "}).then(function(bytes){" +
                " var ok=new Uint8Array(bytes).join(',')==='0,127,128,255';" +
                " return Originals.remove(item.audioId).then(function(){" +
                "  window.audioProbe=ok?'ok':'Audio bytes did not round trip';" +
                " });" +
                "}).catch(fail);}catch(e){fail(e);}})()");
        await("window.audioProbe && window.audioProbe!=='pending'");
        if (!"true".equals(js("window.audioProbe==='ok'")))
            throw new AssertionError("Original audio storage failed: " + js("window.audioProbe"));
    }

    // Exercise explicit audio sharing without launching another app.
    private void checkAudioTransfer() throws InterruptedException {
        js("(function(){var old=window.tabulateInput;window.shareProbe='';" +
                "window.tabulateInput=function(k,v){" +
                " if(k==='audioReady'){" +
                "  if(!window.shareProbe){window.shareProbe='opening';TabulateAndroid.postMessage('audio:data:AQID');}" +
                "  else{window.shareProbe='ready';window.tabulateInput=old;TabulateAndroid.postMessage('audio:abort');}" +
                " }else if(k==='error'){window.shareProbe='rejected';window.tabulateInput=old;}" +
                " else old(k,v);" +
                "};TabulateAndroid.postMessage('shareAudio:'+JSON.stringify({ext:'wav'}));})()");
        await("window.shareProbe==='ready'");
    }

    // This test only runs on the clean, disposable emulator. A fake key must
    // never be reflected in a receipt or used to make a network request.
    private void checkApiBridge() throws InterruptedException {
        js("window.apiProbe={};window.fakeKey='sk-'+'placeholder'.repeat(3);" +
           "window.addEventListener('plan-result',function(e){var d=e.detail;" +
           " if(!/^probe/.test(d.requestId))return;" +
           " apiProbe[d.requestId]={connected:d.apiConnected,failed:!!d.message,missing:/Connect your OpenAI API key/.test(d.message)};" +
           " if(JSON.stringify(d).indexOf(fakeKey)>=0)apiProbe.leaked=true;" +
           "});window.probe=function(type,id,extra){TabulatePlan.command(type," +
           " JSON.stringify(Object.assign({requestId:id},extra||{})));};" +
           "probe('apiStatus','probeInitial')");
        await("apiProbe.probeInitial && apiProbe.probeInitial.connected===false && !apiProbe.probeInitial.failed");
        js("probe('apiConnect','probeSave',{key:fakeKey})");
        await("apiProbe.probeSave && apiProbe.probeSave.connected && !apiProbe.probeSave.failed");
        js("probe('status','probeCheck')");
        await("apiProbe.probeCheck && apiProbe.probeCheck.connected");
        js("probe('apiRender','probeBad',{instructions:'Return a WAV',input:'Reverse it',audioUrl:'https://invalid.example/x'})");
        await("apiProbe.probeBad && apiProbe.probeBad.failed && !apiProbe.probeBad.missing && !apiProbe.leaked");
        js("probe('apiDisconnect','probeClear')");
        await("apiProbe.probeClear && apiProbe.probeClear.connected===false && !apiProbe.probeClear.failed");
        // Above the old 150 kB limit. With no key saved the bridge must
        // report the original request ID, without attempting plan sign-in.
        js("probe('apiRender','probeRecording',{audioUrl:'data:audio/wav;base64,'+'A'.repeat(300000)," +
           " instructions:'Return a WAV',input:'Reverse it'})");
        await("apiProbe.probeRecording && apiProbe.probeRecording.missing && !apiProbe.leaked");
        js("(function(){var meta=JSON.stringify({requestId:'probeChunks',instructions:'Return a WAV',input:'Reverse it'});"+
           "var clip='data:audio/wav;base64,'+'A'.repeat(5*1024*1024);"+
           "for(var i=0;i<clip.length;i+=262144)if(!TabulatePlan.commandAudio(meta,clip.slice(i,i+262144),i+262144>=clip.length))throw Error('Chunk rejected');"+
           "})()");
        await("apiProbe.probeChunks && apiProbe.probeChunks.missing && !apiProbe.leaked");
    }

    // Feed a simulated completed download to the installed bridge without a
    // test-only entry point in the release APK. Span several Base64 chunks
    // and check every returned byte, including the final partial chunk.
    private void checkDownload(Activity activity) throws Exception {
        js("window.addEventListener('plan-result',function(e){var d=e.detail;"+
           "if(d.requestId!=='probeDownload')return;"+
           "var b=atob(d.result.split(',')[1]);"+
           "if(b.length!==1048577||window.__tabulateWav)return;"+
           "for(var i=0;i<b.length;i++)if(b.charCodeAt(i)!==(i&255))return;"+
           "window.downloadProbe=true;});");
        java.lang.reflect.Field account=activity.getClass().getDeclaredField("account");
        account.setAccessible(true);
        Object bridge=account.get(activity);
        java.lang.reflect.Field version=bridge.getClass().getDeclaredField("version");
        version.setAccessible(true);
        int ticket=((java.util.concurrent.atomic.AtomicInteger)version.get(bridge)).get();
        java.lang.reflect.Method reply=bridge.getClass().getDeclaredMethod("respond",
                String.class,String.class,String.class,Object.class,int.class,String.class);
        reply.setAccessible(true);
        byte[] audio=new byte[1048577];
        for(int i=0;i<audio.length;i++)audio[i]=(byte)i;
        reply.invoke(bridge,"apiRender",null,null,audio,ticket,"probeDownload");
        await("window.downloadProbe && !apiProbe.leaked");
    }

    @Override public void onStart() {
        Bundle report = new Bundle();
        try {
            RemoteRenderTest.main(new String[0]);
            Activity activity = startActivitySync(new Intent(Intent.ACTION_MAIN)
                    .setClassName("org.ld0.tabulate", "org.ld0.tabulate.MainActivity")
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
            runOnMainSync(() -> page = find(activity.getWindow().getDecorView()));
            if (page == null) throw new AssertionError("No WebView");
            waitForDocument();
            await("window.TabulatePlan && window.TabulateAndroid && typeof window.tabulateInput === 'function' && document.getElementById('record')");
            checkAudioStore();
            checkAudioTransfer();
            checkApiBridge();
            checkDownload(activity);
            js("(function(){var original = window.tabulateInput;" +
                    "var s = window.checkInput = {chunks:0};" +
                    "window.tabulateInput=function(k,v){" +
                    " if (k==='pcm') {if (atob(v).length>=2048) ++s.chunks;} else s[k]=v;" +
                    " return original(k,v); };" +
                    "document.getElementById('record').click();})()");
            await("checkInput.start >= 16000 && checkInput.chunks >= 4 && /stop/i.test(document.getElementById('record').textContent)");
            js("document.getElementById('record').click()");
            await("checkInput.stop === '' && !checkInput.error && /record/i.test(document.getElementById('record').textContent)");
            report.putString("stream", "Tabulate capture passed " + js("checkInput"));
            finish(Activity.RESULT_OK, report);
        } catch (Throwable t) {
            report.putString("stream", "Tabulate capture failed " + t);
            finish(Activity.RESULT_CANCELED, report);
        }
    }
}
