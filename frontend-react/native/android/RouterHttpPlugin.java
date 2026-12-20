package com.macguard.wifi;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Requetes HTTP natives vers l'interface d'administration du routeur.
 *
 * La WebView ne peut pas appeler directement la box (pas d'en-tetes CORS,
 * cookies inaccessibles en JavaScript). Ce plugin effectue les requetes en
 * Java, sans suivre les redirections, et renvoie le corps de la reponse ainsi
 * que les en-tetes Set-Cookie pour que le client JavaScript gere la session.
 */
@CapacitorPlugin(name = "RouterHttp")
public class RouterHttpPlugin extends Plugin {

    private final ExecutorService executor = Executors.newCachedThreadPool();

    @PluginMethod
    public void request(PluginCall call) {
        final String url = call.getString("url");
        final String method = call.getString("method", "GET");
        final String body = call.getString("body", null);
        final Integer timeoutArg = call.getInt("timeoutMs", 15000);
        final int timeoutMs = timeoutArg != null && timeoutArg > 0 ? timeoutArg : 15000;
        final JSObject headersObj = call.getObject("headers");

        if (url == null || url.isEmpty()) {
            call.reject("URL manquante");
            return;
        }

        final List<String[]> headers = new ArrayList<>();
        if (headersObj != null) {
            Iterator<String> keys = headersObj.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                String value = headersObj.optString(key, "");
                if (key != null && !key.isEmpty()) {
                    headers.add(new String[] { key, value });
                }
            }
        }

        executor.execute(() -> {
            HttpURLConnection connection = null;
            try {
                URL target = new URL(url);
                connection = (HttpURLConnection) target.openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(timeoutMs);
                connection.setReadTimeout(timeoutMs);
                connection.setUseCaches(false);
                connection.setDoInput(true);
                connection.setRequestMethod(method == null ? "GET" : method);

                for (String[] header : headers) {
                    String name = header[0];
                    if (name.equalsIgnoreCase("Host")
                            || name.equalsIgnoreCase("Content-Length")
                            || name.equalsIgnoreCase("Connection")
                            || name.equalsIgnoreCase("Transfer-Encoding")) {
                        continue;
                    }
                    try {
                        connection.setRequestProperty(name, header[1]);
                    } catch (IllegalArgumentException ignored) {
                        // en-tete interdit par HttpURLConnection : ignore
                    }
                }

                if (body != null) {
                    byte[] payload = body.getBytes(StandardCharsets.UTF_8);
                    connection.setDoOutput(true);
                    connection.setFixedLengthStreamingMode(payload.length);
                    try (OutputStream out = connection.getOutputStream()) {
                        out.write(payload);
                        out.flush();
                    }
                }

                int status = connection.getResponseCode();
                String statusText = connection.getResponseMessage();
                InputStream stream =
                        status >= 400 ? connection.getErrorStream() : connection.getInputStream();

                String responseBody = "";
                if (stream != null) {
                    try (InputStream in = stream) {
                        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                        byte[] chunk = new byte[8192];
                        int read;
                        while ((read = in.read(chunk)) != -1) {
                            buffer.write(chunk, 0, read);
                        }
                        responseBody = new String(buffer.toByteArray(), StandardCharsets.UTF_8);
                    }
                }

                List<String> cookies = new ArrayList<>();
                Map<String, List<String>> responseHeaders = connection.getHeaderFields();
                if (responseHeaders != null) {
                    for (Map.Entry<String, List<String>> entry : responseHeaders.entrySet()) {
                        String key = entry.getKey();
                        if (key != null
                                && key.equalsIgnoreCase("Set-Cookie")
                                && entry.getValue() != null) {
                            cookies.addAll(entry.getValue());
                        }
                    }
                }

                JSObject result = new JSObject();
                result.put("status", status);
                result.put("statusText", statusText == null ? "" : statusText);
                result.put("body", responseBody);
                result.put("setCookies", new JSArray(cookies));
                call.resolve(result);
            } catch (Exception error) {
                String message = error.getMessage();
                if (message == null || message.isEmpty()) {
                    message = error.getClass().getSimpleName();
                }
                call.reject(message, error);
            } finally {
                if (connection != null) {
                    connection.disconnect();
                }
            }
        });
    }
}
