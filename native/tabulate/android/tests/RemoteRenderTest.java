package org.ld0.tabulate;

// Runs in Android instrumentation or on the host with org.json and the Android SDK jar.
// All HTTPS responses are in memory. No API key or network session is needed.
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.cert.Certificate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import javax.net.ssl.HttpsURLConnection;

public final class RemoteRenderTest {
    private static final String KEY = "sk-test-only-not-a-real-key";
    private static final String ID = "cntr_Test1";
    private static final String CREATED = "/v1/containers/" + ID;
    private static final String FILES = CREATED + "/files";
    private static final String MSG = "  麦克风 🎵 \"Reverse\" the reverb.\nKeep the last beat dry. {\"audio_url\":\"\"}  ";
    private static void check(boolean ok) { if (!ok) throw new AssertionError(); }
    private static byte[] wav(int n) {
        return ByteBuffer.allocate(n).order(ByteOrder.LITTLE_ENDIAN)
                .putInt(0x46464952).putInt(n - 8).putInt(0x45564157)
                .putInt(0x20746d66).putInt(16).putShort((short)1).putShort((short)1)
                .putInt(44100).putInt(88200).putShort((short)2).putShort((short)16)
                .putInt(0x61746164).putInt(n - 44).putShort((short)-2026).array();
    }
    private static final String AUDIO = Base64.getEncoder().encodeToString(wav(98000));
    private static JSONObject input() throws Exception {
        return new JSONObject().put("instructions", "Return edited.wav").put("input", MSG)
                .put("audioUrl", "data:audio/wav;base64," + AUDIO)
                .put("url","https://other.example/").put("model","untrusted").put("effort","max");
    }
    private static final class Wire implements RemoteRender.Connect {
        final List<String> calls = new ArrayList<>();
        final List<String> stages = new ArrayList<>();
        final RemoteRender job = new RemoteRender(KEY,(k,v)->{stages.add(k);check(!v.contains(KEY));},this);
        String mime = "wav", filename = "edited.wav";
        Wire() throws Exception {}
        int renderStatus = 200, length = 44100;
        boolean cancel, timedOut, invalidContainer, skipFile, pathInjection, wrongWave, volume;
        @Override public HttpsURLConnection open(URL url) {
            check(url.getProtocol().equals("https") && url.getAuthority().equals("api.openai.com"));
            check(url.getQuery()==null && url.getRef()==null);
            return new HttpsURLConnection(url) {
                final ByteArrayOutputStream sent = new ByteArrayOutputStream();
                byte[] response;
                int declared = -1;
                @Override public void setFixedLengthStreamingMode(int length) { declared = length; }
                @Override public void connect() { throw new AssertionError(); }
                @Override public boolean usingProxy() { return false; }
                @Override public String getCipherSuite() { return ""; }
                @Override public Certificate[] getLocalCertificates() { return null; }
                @Override public Certificate[] getServerCertificates() { return null; }
                @Override public void disconnect() {}
                @Override public int getContentLength() { return volume && response != null ? response.length : -1; }
                int streamed;
                @Override public OutputStream getOutputStream() {
                    if (!volume || declared < 1024*1024) return sent;
                    return new OutputStream(){
                        public void write(int b){throw new AssertionError();}
                        public void write(byte[] a,int off,int len){
                            check(len<=32768);
                            streamed+=len;
                        }
                    };
                }
                @Override public InputStream getInputStream() { return new ByteArrayInputStream(response); }
                @Override public int getResponseCode() throws IOException {
                    check(!getInstanceFollowRedirects() && !getUseCaches() && getConnectTimeout() > 0);
                    check(("Bearer " + KEY).equals(getRequestProperty("Authorization")));
                    check(getReadTimeout()>0 && getReadTimeout()<=900000);
                    String call = getRequestMethod() + " " + getURL().getPath();
                    calls.add(call);
                    String body = sent.toString("UTF-8");
                    check(!body.contains(KEY));
                    if (call.startsWith("POST")) check(declared==sent.size()+streamed);
                    try {
                        if (call.equals("POST /v1/containers")) {
                            JSONObject create = new JSONObject(body);
                            check(create.getString("name").equals("Tabulate") && create.getString("memory_limit").equals("1g"));
                            JSONObject expiry = create.getJSONObject("expires_after");
                            check(expiry.getInt("minutes")==20 && expiry.getString("anchor").equals("last_active_at"));
                            reply(new JSONObject().put("id", invalidContainer?"cntr_a/../other":ID));
                        } else if (call.equals("POST " + FILES)) {
                            String boundary = getRequestProperty("Content-Type").split("boundary=")[1];
                            if (volume) check(streamed>40*1024*1024);
                            else check(body.equals("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"recording.txt\"\r\nContent-Type: text/plain\r\n\r\n" + AUDIO + "\r\n--" + boundary + "--\r\n"));
                            reply(new JSONObject().put("id","cfile_input").put("container_id",ID));
                        } else if (call.equals("POST /v1/responses")) {
                            check(getReadTimeout()==900000);
                            if (volume) {
                                check(streamed>40*1024*1024);
                                reply(new JSONObject().put("status","completed"));
                                return 200;
                            }
                            JSONObject message = new JSONObject(body);
                            check(message.getString("model").equals("gpt-6.3-astra") && !message.getBoolean("store"));
                            check(message.getString("tool_choice").equals("required"));
                            check(message.getString("instructions").equals("Return edited.wav"));
                            JSONArray input=message.getJSONArray("input");
                            check(input.length()==1 && input.getJSONObject(0).getString("role").equals("user"));
                            JSONArray content=input.getJSONObject(0).getJSONArray("content");
                            check(content.length()==2 && content.getJSONObject(0).getString("type").equals("input_audio"));
                            check(content.getJSONObject(0).getString("audio_url").equals("data:audio/"+mime+";base64,"+AUDIO));
                            check(content.getJSONObject(1).getString("type").equals("input_text"));
                            check(content.getJSONObject(1).getString("text").equals(MSG));
                            check(message.getJSONObject("reasoning").getString("effort").equals("max"));
                            check(!body.contains("other.example"));
                            JSONArray tools=message.getJSONArray("tools");
                            check(tools.length()==1 && tools.getJSONObject(0).getString("container").equals(ID));
                            check(tools.getJSONObject(0).getString("type").equals("code_interpreter"));
                            reply(new JSONObject().put("status","completed"));
                            if (cancel) job.cancel();
                            if (timedOut) job.timeout();
                            return renderStatus;
                        } else if (call.equals("GET " + FILES)) {
                            JSONArray list = new JSONArray()
                                    .put(file("cfile_input",ID,"user","edited.wav"))
                                    .put(file("cfile_unrelated","cntr_Other","assistant","edited.wav"))
                                    .put(file("cfile_input",ID,"assistant","edited.wav"))
                                    .put(file("cfile_wrong",ID,"assistant","notes.txt"));
                            if (!skipFile) {
                                if (filename.equals("edited.wav")) list.put(file("cfile_preview",ID,"assistant","scratch.wav"));
                                list.put(file(pathInjection?"cfile_a/../other":"cfile_done",ID,"assistant",filename));
                            }
                            reply(new JSONObject().put("data",list));
                        } else if (call.equals("GET " + FILES + "/cfile_done/content")) {
                            response = wav(length);
                            if (wrongWave) response[9]=0;
                        } else if (call.equals("DELETE " + CREATED)) {
                            check(getConnectTimeout()<=4000 && getReadTimeout()<=4000);
                            return 204;
                        } else throw new AssertionError("Unexpected destination");
                        return 200;
                    } catch (Exception e) { throw new AssertionError(e); }
                }
                JSONObject file(String id,String workspace,String source,String path)throws Exception{
                    return new JSONObject().put("id",id).put("container_id",workspace).put("source",source).put("path","/mnt/data/"+path);
                }
                void reply(JSONObject value){response=value.toString().getBytes(StandardCharsets.UTF_8);}
            };
        }
        void fail(int count) throws Exception {
            try{job.render(input());throw new AssertionError("Expected rejection");}
            catch(PlanProtocol.Notice expected){check(!expected.getMessage().contains(KEY));}
            check(calls.size()==count);
            if(count>1)check(calls.get(count-1).equals("DELETE "+CREATED));
        }
    }
    static void levels() throws Exception {
        for(String level:new String[]{"low","medium","high","xhigh","max",null}){
            JSONObject data=input().put("effort",level);
            JSONObject req=RemoteRender.editMetadata(data,ID);
            check((level==null?"max":level).equals(req.getJSONObject("reasoning").getString("effort")));
        }
        Wire bad=new Wire();
        try {bad.job.render(input().put("effort","other"));throw new AssertionError();}
        catch(PlanProtocol.Notice expected){check(bad.calls.isEmpty());}
    }
    static void volume() throws Exception {
        check(RemoteRender.MAX_WAV==24*1024*1024 && PlanProtocol.AUDIO_URL_LIMIT==40*1024*1024);
        check(RemoteRender.TIMEOUT_MS==900000);
        String prefix="data:audio/wav;base64,";
        char[] letters=new char[262144];
        Arrays.fill(letters,'A');
        String block=new String(letters);
        RemoteRender.Recording audio=new RemoteRender.Recording("{}");
        check(audio.add(prefix+block.substring(prefix.length()),false));
        for (int n=1;n<159;n++) check(audio.add(block,false));
        check(!audio.add(block+"AA",true));
        check(audio.add(block.substring(2),true));
        Wire wire=new Wire();wire.volume=true;wire.length=RemoteRender.MAX_WAV;
        check(wire.job.render(input().put("audioUrl",(Object)null),audio).length==wire.length);
        check(audio.pieces.isEmpty());
    }
    public static void main(String[] args) throws Exception {
        levels();
        volume();
        RemoteRender.Recording parts=new RemoteRender.Recording("{}");
        String clip=input().getString("audioUrl");
        check(parts.add(clip.substring(0,901),false));
        check(parts.add(clip.substring(901),true));
        Wire split=new Wire();
        check(Arrays.equals(split.job.render(input().put("audioUrl",(Object)null),parts),wav(split.length)));
        for (String mime:new String[]{"wav","mpeg","mp4","ogg","webm"}) {
            Wire ok=new Wire();
            ok.mime=mime;
            if (!mime.equals("wav")) ok.filename="Final Mix.WAV";
            JSONObject data=input().put("audioUrl","data:audio/"+mime+";base64,"+AUDIO);
            check(Arrays.equals(ok.job.render(data),wav(ok.length)));
            check(ok.calls.size()==6 && ok.calls.get(5).equals("DELETE "+CREATED));
            check(ok.stages.equals(Arrays.asList("Workspace","Upload","Render","Download")));
        }
        for (String value:new String[]{"https://example.com/audio.wav","data:audio/wav;base64,=abc",
                "data:text/plain;base64,YWJj","data:audio/ogg;base64,YWJj\n",null}) {
            Wire invalid=new Wire();
            try {invalid.job.render(input().put("audioUrl",value));throw new AssertionError();}
            catch(PlanProtocol.Notice expected){check(invalid.calls.isEmpty());}
        }
        Wire cancel=new Wire();cancel.cancel=true;cancel.fail(4);
        Wire timed=new Wire();timed.timedOut=true;timed.fail(4);
        Wire bad=new Wire();bad.invalidContainer=true;bad.fail(1);
        Wire wrong=new Wire();wrong.pathInjection=true;wrong.fail(5);
        Wire missing=new Wire();missing.skipFile=true;missing.fail(5);
        Wire corrupt=new Wire();corrupt.wrongWave=true;corrupt.fail(6);
        Wire huge=new Wire();huge.length=24*1024*1024+2;huge.fail(6);
        for(int status:new int[]{302,400,401,403,404,429,503}){
            Wire err=new Wire();err.renderStatus=status;err.fail(4);
        }
        System.out.println("OpenAI workspace, exact prompt and audio, five MIME types, WAV results, 40 MiB/24 MiB streaming, effort, cancellation, HTTP failures and cleanup passed.");
    }
}
