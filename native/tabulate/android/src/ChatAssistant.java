// Adapted from new-human-shell/ancestral b01b9f9, native ChatGPT plan sign-in.
package org.ld0.tabulate;

import android.app.Activity;
import android.content.Intent;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.SystemClock;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.UUID;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import static org.ld0.tabulate.PlanProtocol.*;

/** Sign-in and the independent Smart fix API key share encrypted storage.
 * The WebView receives audio, public account details and connection status.
 * Credentials are never returned to the page. */
public final class ChatAssistant {
    // Keep the pending callback and account executor independent of a single
    // Activity. Android may recreate the screen while the browser is in front.
    private static ChatAssistant instance;
    private final Context app;
    private final Handler main=new Handler(Looper.getMainLooper());
    private volatile Activity activity;
    private WebView web;
    private boolean resumed;
    private String pendingResult;
    private int pendingTicket;
    private String stage;
    private volatile boolean signingIn;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final AtomicInteger version=new AtomicInteger();
    private final PlanProtocol net=new PlanProtocol();
    private volatile RemoteRender rendering;
    private RemoteRender.Recording incoming;
    private WaveDelivery delivery;
    private volatile ServerSocket receiver;
    private JSONObject db;
    private JSONArray textModels=new JSONArray();
    private static final String KEY="Tabulate-Plan-1";
    private static final String DYNAMIC="dynamic_agent_client";
    private static final String REVOKE=ISSUER+"/api/accounts/oauth/revoke";
    private ChatAssistant(Context context){app=context;}
    static ChatAssistant attach(Activity a,WebView w){
        if(instance==null)instance=new ChatAssistant(a.getApplicationContext());
        instance.activity=a;instance.web=w;instance.resumed=false;
        return instance;
    }
    void onPause(Activity owner){if(activity==owner)resumed=false;}
    void onResume(Activity owner){
        if(activity!=owner)return;
        resumed=true;
        if(pendingResult!=null&&pendingTicket==version.get())web.evaluateJavascript(pendingResult,null);
        pendingResult=null;
        if(delivery!=null)delivery.next();
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('plan-resume'))",null);
    }
    void detach(Activity owner){
        if(activity!=owner)return;
        activity=null;web=null;resumed=false;pendingResult=null;delivery=null;
        if(!signingIn||owner.isFinishing())stop();
    }
    private void progress(String at,String text){
        progress(at,text,version.get(),null);
    }
    private void progress(String at,String text,int ticket,String requestId){
        if(ticket!=version.get())return;
        stage=at;
        main.post(()->{
            if(web!=null&&resumed&&ticket==version.get())web.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('plan-result',{detail:{type:'progress',stage:"+JSONObject.quote(at)+
                ",requestId:"+JSONObject.quote(requestId==null?"":requestId)+",message:"+JSONObject.quote(text)+"}}))",null);
        });
    }
    private long now(){return System.currentTimeMillis()/1000;}
    private String random(){
        byte[] b=new byte[32]; new SecureRandom().nextBytes(b); return url64(b);
    }

    private SecretKey key(boolean create)throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        if(ks.containsAlias(KEY))return (SecretKey)ks.getKey(KEY,null);
        if(!create)throw new Notice("Android could not open saved accounts. You can continue offline.");
        KeyGenerator gen=KeyGenerator.getInstance("AES","AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(KEY,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return gen.generateKey();
    }
    private SharedPreferences prefs(){return app.getSharedPreferences("tabulate.plan",0);}
    private void load()throws Exception{
        if(db!=null)return;
        String saved=prefs().getString("accounts",null);
        if(saved==null){
            db=new JSONObject().put("host","urn:uuid:"+UUID.randomUUID()).put("profiles",new JSONArray()).put("selected",-1);
            save();return;
        }
        String[] parts=saved.split("[.]");
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(128,decode(parts[0])));
        db=json(c.doFinal(decode(parts[1])));
    }
    private void save()throws Exception{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE,key(true));
        String data=url64(c.getIV())+"."+url64(c.doFinal(bytes(db.toString())));
        if(!prefs().edit().putString("accounts",data).commit())throw new IOException();
    }
    // Stored in the same encrypted, non-backed-up record, separately from ChatGPT sign-in.
    private void setAudioKey(String value)throws Exception{
        Object previous=db.opt("audioApiKey");
        db.put("audioApiKey",value);
        try{save();}
        catch(Exception e){db.put("audioApiKey",previous);throw e;}
    }
    private byte[] apiRender(JSONObject data,RemoteRender.Recording recording,int ticket)throws Exception{
        if(!db.has("audioApiKey"))throw new Notice("Connect your OpenAI API key first.");
        String requestId=data.optString("requestId","");
        RemoteRender job=new RemoteRender(audioKey(db.opt("audioApiKey")),
                (at,message)->progress(at,message,ticket,requestId));
        Runnable timeout=job::timeout;
        rendering=job;
        try{
            if(ticket!=version.get())throw new Notice("Canceled.");
            main.postDelayed(timeout,RemoteRender.TIMEOUT_MS);
            byte[] wav=job.render(data,recording);
            if(ticket!=version.get())throw new Notice("Canceled.");
            return wav;
        }finally{
            main.removeCallbacks(timeout);
            rendering=null;
        }
    }
    private JSONArray profiles()throws Exception{return db.getJSONArray("profiles");}
    private JSONObject current()throws Exception{
        JSONObject p=profiles().optJSONObject(db.optInt("selected",-1));
        if(p==null)throw new Notice("Connect a ChatGPT account first.");
        return p;
    }
    // A web URL can't identify which account will display Usage. Keep the
    // selected identity on this device and never fall back to a browser.
    private void showUsage(int ticket)throws Exception{
        JSONObject p=profiles().optJSONObject(db.optInt("selected",-1));
        boolean signedIn=p!=null&&p.has("sub")&&p.has("id_token");
        String email=signedIn?p.optString("email","").trim():"";
        String account=!signedIn?"No ChatGPT account is signed in here.":
            email.isEmpty()?"The selected account has no email to compare.":
            "This app uses\n"+email;
        main.post(()->{
            Activity owner=activity;
            if(owner==null||!resumed||owner.isFinishing()||owner.isDestroyed()||ticket!=version.get())return;
            new android.app.AlertDialog.Builder(owner)
                .setTitle("Check ChatGPT usage")
                .setMessage(account+"\n\nCheck the email in ChatGPT before reviewing Usage or changing credit settings. If it differs, stop. This app can’t select an account in ChatGPT.")
                .setNegativeButton("Close",null)
                .setNeutralButton("Copy link",(dialog,button)->{
                    android.content.ClipboardManager clip=(android.content.ClipboardManager)owner.getSystemService(Context.CLIPBOARD_SERVICE);
                    if(clip!=null)clip.setPrimaryClip(android.content.ClipData.newPlainText("ChatGPT Usage","https://chatgpt.com/settings/usage"));
                })
                .setPositiveButton("Open ChatGPT",(dialog,button)->{
                    // Package-only launch, no URL, account hint, tokens or project data.
                    try{
                        owner.startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                            .setPackage("com.openai.chatgpt").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED));
                    }catch(RuntimeException unavailable){
                        android.widget.Toast.makeText(owner,"ChatGPT couldn’t open. Check Usage on a signed-in device.",android.widget.Toast.LENGTH_LONG).show();
                    }
                }).show();
        });
    }
    private void open(String url)throws Exception{
        if(activity==null)throw new IOException();
        Intent browser=new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE);
        android.os.Bundle extras=new android.os.Bundle();extras.putBinder("android.support.customtabs.extra.SESSION",null);browser.putExtras(extras);
        FutureTask<Boolean> opened=new FutureTask<>(()->{
            try{
                if(activity==null||activity.isFinishing())return false;
                activity.startActivity(browser);return true;
            }catch(RuntimeException e){return false;}
        });
        main.post(opened);
        if(!opened.get(8,TimeUnit.SECONDS))throw new Notice("Choose an Android browser to complete sign-in.");
    }

    private Uri callback(ServerSocket ss,String host,String state,int ticket)throws Exception{
        long end=SystemClock.elapsedRealtime()+600000;
        ss.setSoTimeout(1000);
        while(ticket==version.get() && SystemClock.elapsedRealtime()<end){
            try(Socket s=ss.accept()){
                s.setSoTimeout(2000);
                InputStream in=new BufferedInputStream(s.getInputStream()); ByteArrayOutputStream b=new ByteArrayOutputStream();
                int last=0;
                while(b.size()<16384){
                    int v=in.read();if(v<0)break;
                    b.write(v);last=(last<<8)|v;if(last==0x0d0a0d0a)break;
                }
                if(last!=0x0d0a0d0a)continue;
                String[] rows=b.toString("US-ASCII").split("\r\n");
                String[] req=rows[0].split(" ");
                if(req.length!=3||!"GET".equals(req[0])||!req[1].startsWith("/auth/callback?"))continue;
                boolean good=false;
                for(String line:rows)if(line.regionMatches(true,0,"host:",0,5)
                        &&host.equalsIgnoreCase(line.substring(5).trim()))good=true;
                if(!good)continue;
                Uri u=Uri.parse("http://"+host+req[1]);
                if(!state.equals(u.getQueryParameter("state")))continue;
                for(String name:new String[]{"state","code","client_id","error","iss"})
                    if(u.getQueryParameters(name).size()>1)throw new SecurityException();
                boolean validIssuer=u.getQueryParameter("iss")==null||ISSUER.equals(u.getQueryParameter("iss"));
                boolean ok=validIssuer&&u.getQueryParameter("error")==null
                        &&u.getQueryParameter("code")!=null&&!u.getQueryParameter("code").isEmpty();
                // Static page. Never reflect query parameters, tokens, or user identity.
                String title=ok?"Approval received":"Sign-in incomplete";
                String page="<!doctype html><html lang=en><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
                    +"<title>Tabulate</title><style>body{background:#f5f0e4;color:#23332d;font:18px/1.5 system-ui;"
                    +"max-width:28em;margin:12vh auto;padding:24px}h1{font:600 32px Georgia}a{display:block;text-align:center;"
                    +"color:white;background:#23332d;padding:14px;border:3px solid #553922;box-shadow:0 4px #28190e;text-decoration:none;font-weight:600}</style></head>"
                    +"<body><strong>Tabulate</strong><h1>"+title+"</h1><p>"
                    +(ok?"Open Tabulate to finish checking your account.":"Open Tabulate to review sign-in and try again.")
                    +"</p><a href='intent://return/#Intent;scheme=tabulate-home;package=org.ld0.tabulate;end'>Return to Tabulate</a>"
                    +"<p>If the button does not open the app, close this tab or switch back to Tabulate.</p></body></html>";
                try{
                    s.getOutputStream().write(bytes("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n"
                        +"Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'\r\n"
                        +"Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\nContent-Length: "+bytes(page).length+"\r\n\r\n"+page));
                }catch(IOException ignored){}
                if(!validIssuer)throw new SecurityException();
                if(!ok)throw new Notice("Approval was cancelled or declined. You can try again or work offline.");
                return u;
            }catch(IOException ignored){if(ss.isClosed())break;}
        }
        throw new Notice("Sign-in expired or was cancelled. Tap Continue with ChatGPT to try again.");
    }
    private void login(int i,int ticket,boolean consent)throws Exception{
        progress("Android","Preparing the browser connection…");
        int attempt=PlanLoginService.start(app);
        try{authorize(i,ticket,consent);}finally{PlanLoginService.end(app,attempt);}
    }
    private void authorize(int i,int ticket,boolean consent)throws Exception{
        JSONObject p=i<0?new JSONObject():profiles().getJSONObject(i);
        String state=random(),nonce=random(),verifier=random();
        String challenge=url64(MessageDigest.getInstance("SHA-256").digest(bytes(verifier)));
        String redirect; Uri result;
        stage="Local return";
        try(ServerSocket ss=new ServerSocket(0,5,InetAddress.getByName("127.0.0.1"))){
            receiver=ss;
            String host="127.0.0.1:"+ss.getLocalPort();
            redirect="http://"+host+"/auth/callback";
            String url=ISSUER+"/api/accounts/authorize?"+form(
                "prompt",consent&&i>=0?"consent":null,
                "client_id",p.optString("client",DYNAMIC),"agent_name_hint",i<0?"Tabulate":null,
                "ext_agent_host_id",db.getString("host"),"response_type","code",
                "redirect_uri",redirect,"scope",SCOPE,"resource",API,"state",state,"nonce",nonce,
                "code_challenge_method","S256","code_challenge",challenge,
                "login_hint",p.optString("email",null),"id_token_hint",p.optString("id_token",null));
            if(ticket!=version.get())return;
            stage="Browser";
            open(url);
            progress("Browser return","Finish sign-in in the browser, then come back to Tabulate.");
            result=callback(ss,host,state,ticket);
        } finally{receiver=null;}
        if(ticket!=version.get())return;
        progress("Registration","Approval received. Checking registration…");
        String issued=result.getQueryParameter("client_id");
        if(i<0){
            if(issued==null||issued.trim().isEmpty()||issued.length()>512||issued.equals(DYNAMIC))
                throw new Notice("OpenAI did not return an app registration. Try signing in again.");
            for(int k=0;k<profiles().length();k++){
                JSONObject existing=profiles().getJSONObject(k);
                if(issued.equals(existing.optString("client"))){
                    if(existing.has("sub"))throw new Notice("This account is already registered. Select it to reconnect.");
                    i=k;p=existing;break;
                }
            }
            if(i<0){
                i=profiles().length();profiles().put(p.put("client",issued));
            }
            db.put("pending",i);save();
        }else if(issued!=null&&!issued.equals(p.getString("client")))throw new SecurityException();
        String client=p.getString("client");
        progress("Code exchange","Connecting your ChatGPT account…");
        JSONObject tokens=new JSONObject(net.request(TOKEN,null,form("grant_type","authorization_code",
            "client_id",client,"code",result.getQueryParameter("code"),"code_verifier",verifier,
            "redirect_uri",redirect,"resource",API),false));
        progress("Verification keys","Checking the OpenAI signature…");
        JSONArray keys=new JSONObject(net.request(ISSUER+"/.well-known/jwks.json",null,null,false)).getJSONArray("keys");
        stage="Verify account";
        JSONObject identity=claims(tokens.getString("id_token"),client,nonce,keys,now());
        if(p.has("sub")&&!p.getString("sub").equals(identity.getString("sub")))throw new SecurityException();
        if(ticket!=version.get())return;
        stage="Plan permissions";
        JSONObject next=credentials(tokens,null,now()).put("client",client).put("sub",identity.getString("sub"))
            .put("email",identity.optString("email",p.optString("email",null)));
        if(p.has("email")&&!p.getString("email").equalsIgnoreCase(next.optString("email")))
            throw new Notice("The email changed. Your saved account was kept. Check the account before reconnecting.");
        stage="Save account";
        profiles().put(i,next);
        db.remove("pending");
        int previous=db.optInt("selected",-1);
        JSONObject prior=profiles().optJSONObject(previous);
        // Adding another account must not silently redirect future requests.
        if(previous!=i&&prior!=null&&prior.has("sub")){
            save();
            return;
        }
        select(i);
        stage="Plan permissions";
        if(!granted(next.optString("scope")))
            throw new Notice("Signed in. Enable ChatGPT plan access to test this account.");
    }
    private void select(int i)throws Exception{
        profiles().getJSONObject(i);
        db.put("selected",i);textModels=new JSONArray();save();
    }
    private JSONObject refresh(JSONObject p)throws Exception{
        JSONObject next=p.optJSONObject("rotation");
        String client=p.getString("client"),subject=p.getString("sub");
        if(next==null){
            if(!p.has("refresh_token"))throw new Notice("Sign in again to test the connection.");
            String form=form("grant_type","refresh_token","client_id",client,
                "refresh_token",p.getString("refresh_token"),"resource",API);
            String response;
            try{response=net.request(TOKEN,null,form,false);}
            catch(HttpFailure ex){
                if(ex.unusableRefresh()){clear(p);throw new Notice("This connection has expired. Reconnect your account.");}
                throw ex;
            }
            long received=now();
            try{next=credentials(new JSONObject(response),p.getString("scope"),received);}
            catch(Exception malformed){clear(p);throw new Notice("Could not confirm renewal. Sign in again.");}
            // The previous grant may be spent. Preserve the response under the
            // same encryption before fetching keys, separate from usable access.
            if(next.has("id_token")){
                p.put("rotation",next.put("received",received));
                save();
            }
        }
        String email=p.optString("email",null);
        if(next.has("id_token")){
            stage="Verify renewal";
            JSONArray keys=new JSONObject(net.request(ISSUER+"/.well-known/jwks.json",null,null,false)).getJSONArray("keys");
            try{
                JSONObject id=refreshClaims(next.getString("id_token"),client,subject,keys,next.getLong("received"));
                String renewed=id.optString("email",email);
                if(email!=null&&!email.equalsIgnoreCase(renewed))throw new SecurityException();
                email=renewed;
            }catch(Exception invalid){clear(p);throw new Notice("Could not verify renewal for this account. Sign in again.");}
            next.remove("received");
        }else next.put("id_token",p.getString("id_token"));
        next.put("email",email).put("client",client).put("sub",subject);
        profiles().put(db.getInt("selected"),next);
        save();
        return next;
    }
    private String access()throws Exception{
        JSONObject p=current();
        if(!granted(p.optString("scope")))throw new Notice("Enable ChatGPT plan usage to test this account.");
        if(p.has("rotation")||p.optLong("expires")<now()+90){
            String prior=stage;stage="Refresh sign-in";
            p=refresh(p);
            if(!granted(p.optString("scope")))throw new Notice("Reconnect and enable ChatGPT plan use.");
            if(p.getLong("expires")<=now())throw new Notice("The saved approval expired. Retry the request.");
            stage=prior;
        }
        return p.getString("access");
    }
    private void clear(JSONObject p)throws Exception{
        for(String k:new String[]{"refresh_token","access","id_token","scope","expires","rotation"})p.remove(k);
        textModels=new JSONArray();save();
    }
    private void signOut()throws Exception{
        JSONObject p=current();
        try{
            JSONObject latest=p.has("rotation")?p.getJSONObject("rotation"):p;
            if(latest.has("refresh_token")){
                String data=form("token",latest.getString("refresh_token"),"token_type_hint","refresh_token","client_id",p.getString("client"));
                for(int i=0;i<2;i++)try{net.request(REVOKE,null,data,false);break;}
                catch(Exception ex){if(i==1)throw new Notice("Signed out on this phone. Couldn’t confirm revocation. Review access in ChatGPT.");}
            }
        }finally{clear(p);}
    }
    private void discoverText()throws Exception{
        stage="Load models";
        textModels=new JSONArray();
        textModels=catalog(net.request(API+"/models",access(),null,false),false);
    }
    private String checkPlan(JSONObject data,int ticket)throws Exception{
        String model=data.getString("model");
        // A stale cached grant alone doesn't prove this account can make requests.
        discoverText();
        if(ticket!=version.get())throw new Notice("Canceled.");
        for(int i=0;i<textModels.length();i++){
            if(model.equals(textModels.getJSONObject(i).getString("slug"))){
                stage="Test request";
                String token=access();
                if(ticket!=version.get())throw new Notice("Canceled.");
                return net.check(model,token).toString();
            }
        }
        throw new Notice("This model is no longer listed. Choose another model to test.");
    }
    private int selection()throws Exception{
        if(db==null)return -1;
        int current=db.optInt("selected",-1);
        if(current>=0&&profiles().optJSONObject(current)!=null)return current;
        // Recover pending registrations if approval was interrupted.
        int pending=db.optInt("pending",-1);
        if(pending>=0&&profiles().optJSONObject(pending)!=null)return pending;
        for(int i=profiles().length()-1;i>=0;--i){
            JSONObject p=profiles().getJSONObject(i);
            if(!p.has("sub")&&p.has("client"))return i;
        }
        return -1;
    }
    // Send one acknowledged chunk at a time. Large recordings never become a
    // single Base64 Java string or a single giant evaluateJavascript call.
    // All state here belongs to the UI thread except the worker's byte encoding.
    private final class WaveDelivery {
        final byte[] wav;
        final String detail;
        final int ticket;
        int offset;
        boolean waiting;
        WaveDelivery(byte[] wav,String detail,int ticket){
            this.wav=wav;this.detail=detail;this.ticket=ticket;
        }
        void next(){
            if(delivery!=this||web==null||!resumed||waiting||ticket!=version.get())return;
            if(offset==wav.length){
                delivery=null;
                web.evaluateJavascript("(function(){var d="+detail+",a=window.__tabulateWav;"+
                    "delete window.__tabulateWav;d.result='data:audio/wav;base64,'+a.join('');"+
                    "window.dispatchEvent(new CustomEvent('plan-result',{detail:d}));})()",null);
                return;
            }
            waiting=true;
            int start=offset, count=Math.min(192*1024,wav.length-start); // multiple of three
            worker.execute(()->{
                if(ticket!=version.get())return;
                String encoded=android.util.Base64.encodeToString(wav,start,count,android.util.Base64.NO_WRAP);
                String js=(start==0?"window.__tabulateWav=[];":"")+"window.__tabulateWav.push('"+encoded+"')";
                main.post(()->{
                    if(delivery!=this||web==null||ticket!=version.get())return;
                    if(!resumed){waiting=false;return;}
                    web.evaluateJavascript(js,ack->{
                        if(delivery!=this||ticket!=version.get())return;
                        if(ack==null||"null".equals(ack)){
                            delivery=null;
                            web.evaluateJavascript("delete window.__tabulateWav;"+
                                "window.dispatchEvent(new CustomEvent('plan-result',{detail:Object.assign("+
                                detail+",{message:'The audio transfer was interrupted.'})}))",null);
                            return;
                        }
                        offset+=count;
                        waiting=false;
                        next();
                    });
                });
            });
        }
    }
    private void respond(String op,String message,String reason,Object result,int ticket,String requestId){
        try{
            JSONArray labels=new JSONArray();
            if(db!=null)for(int i=0;i<profiles().length();i++){
                JSONObject p=profiles().getJSONObject(i);
                boolean verified=p.has("sub")&&p.has("id_token");
                labels.put(new JSONObject().put("email",p.optString("email","Account "+(i+1)))
                    .put("pending",!p.has("sub")).put("signedIn",verified)
                    .put("connected",verified&&p.has("access")&&granted(p.optString("scope"))));
            }
            boolean wave="apiRender".equals(op)&&result instanceof byte[];
            JSONObject packet=new JSONObject().put("type",op).put("message",message).put("result",wave?null:result)
                .put("apiConnected",db!=null&&db.has("audioApiKey"))
                .put("selected",selection()).put("textModels",textModels).put("accounts",labels);
            if(requestId!=null)packet.put("requestId",requestId);
            if(message!=null)packet.put("stage",stage).put("reason",reason);
            String detail="JSON.parse("+JSONObject.quote(packet.toString())+")";
            String js="window.dispatchEvent(new CustomEvent('plan-result',{detail:"+detail+"}))";
            main.post(()->{
                if(ticket!=version.get()||web==null)return;
                if(wave){
                    delivery=new WaveDelivery((byte[])result,detail,ticket);
                    delivery.next();
                }else if(resumed)web.evaluateJavascript(js,null);
                else {pendingTicket=ticket;pendingResult=js;}
            });
        }catch(Exception ignored){}
    }
    private void stop(){
        synchronized(this){version.incrementAndGet();incoming=null;}
        main.post(()->{
            if(delivery!=null&&delivery.ticket!=version.get()){
                delivery=null;
                if(web!=null)web.evaluateJavascript("delete window.__tabulateWav",null);
            }
        });
        ServerSocket s=receiver;
        if(s!=null)try{s.close();}catch(IOException ignored){}
        RemoteRender current=rendering;
        if(current!=null)current.cancel();
        net.cancel();
    }
    // The bundled WebView slices larger recordings before crossing the Java
    // bridge. The metadata must stay identical through the last slice.
    @JavascriptInterface public synchronized boolean commandAudio(String metadata,String piece,boolean last){
        if(activity==null||metadata==null||metadata.length()>150000||piece==null||piece.length()>262144){
            incoming=null;
            return false;
        }
        if(piece.startsWith("data:"))incoming=new RemoteRender.Recording(metadata);
        if(incoming==null||!metadata.equals(incoming.metadata)||!incoming.add(piece,last)){
            incoming=null;
            return false;
        }
        if(last){
            RemoteRender.Recording complete=incoming;
            incoming=null;
            dispatch("apiRender",metadata,complete);
        }
        return true;
    }
    @JavascriptInterface public void command(String op,String payload){
        dispatch(op,payload,null);
    }
    private void dispatch(String op,String payload,RemoteRender.Recording recording){
        if(activity==null||op==null||payload==null)return;
        if("cancel".equals(op)||"signOut".equals(op)||"apiDisconnect".equals(op))stop();
        final int ticket=version.get();
        if(payload.length()>150000+("apiRender".equals(op)?AUDIO_URL_LIMIT:0)){
            worker.execute(()->{
                if(ticket!=version.get())return;
                stage="Prepare request";
                // Preserve the UI's request ID even if we cannot allocate
                // another full copy of a large inline recording to parse it.
                java.util.regex.Matcher id=java.util.regex.Pattern
                    .compile("\"requestId\"\\s*:\\s*\"([a-zA-Z0-9_-]{1,96})\"").matcher(payload);
                respond(op,"The request was too large to send. Try a smaller change.","Size limit",null,ticket,
                        id.find()?id.group(1):null);
            });
            return;
        }
        worker.execute(()->{
            if(ticket!=version.get())return;
            Object result=null;
            String message=null,reason=null,requestId=null;
            stage="Saved accounts";
            try{
                JSONObject data=new JSONObject(payload);
                requestId=data.optString("requestId","");
                if(requestId.isEmpty())requestId=null;
                if(requestId!=null&&!requestId.matches("[a-zA-Z0-9_-]{1,96}"))return;
                if(!op.equals("cancel"))load();
                switch(op){
                    case "status":case "apiStatus":case "cancel":break;
                    case "apiConnect":setAudioKey(audioKey(data.opt("key")));break;
                    case "apiDisconnect":setAudioKey(null);break;
                    case "apiRender":stage="Make audio";result=apiRender(data,recording,ticket);break;
                    case "login":
                        signingIn=true;
                        try{login(data.getInt("index"),ticket,data.optBoolean("consent",false));}
                        finally{signingIn=false;}
                        break;
                    case "usage":stage="Usage";showUsage(ticket);break;
                    case "select":select(data.getInt("index"));break;
                    case "signOut":stage="Sign out";signOut();break;
                    case "textModels":discoverText();break;
                    case "checkPlan":result=checkPlan(data,ticket);break;
                    default:throw new Notice("This request is unavailable. Reopen Smart fix.");
                }
            }catch(HttpFailure ex){
                message=ex.getMessage();
                reason="HTTP "+ex.code+(ex.reason.isEmpty()?"":" · "+ex.reason);
                if(ex.code==401)textModels=new JSONArray();
            }catch(Notice ex){message=ex.getMessage();reason="Action required";}
            catch(SecurityException ex){
                reason="Verification failed";message="Could not verify the selected ChatGPT account. Check the date and time on this phone and try again.";
            }catch(Exception ex){
                if(ex instanceof java.net.SocketTimeoutException||ex instanceof TimeoutException)reason="Timed out";
                else if(ex instanceof javax.net.ssl.SSLException)reason="TLS connection";
                else if(ex instanceof UnknownHostException)reason="Network name lookup";
                else if(ex instanceof org.json.JSONException)reason="Unexpected response";
                else if(ex instanceof java.security.GeneralSecurityException)reason="Android key storage or signature";
                else if(ex instanceof IOException)reason="Network or storage";
                else reason="Connection interrupted";
                message="Could not finish this step. Try again or use the connection details below.";
            }
            respond(op,message,reason,result,ticket,requestId);
        });
    }
}
