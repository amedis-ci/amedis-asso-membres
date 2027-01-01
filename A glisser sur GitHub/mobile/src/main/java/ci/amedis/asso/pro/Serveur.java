package ci.amedis.asso.pro;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Liaison avec l'ordinateur : le téléphone écoute sur le réseau local, l'ordinateur appelle.
 * Chaque message est chiffré (AES-256-GCM) avec la clé lue dans le QR code ; tout autre appel est refusé.
 * Cette classe n'utilise rien d'Android : elle se vérifie aussi sur un ordinateur.
 */
final class Serveur {

    /** Reçoit la demande en clair et rend la réponse en clair (ou null : refus). */
    interface Traitement { String traiter(String demande) throws Exception; }

    static final int PORT = 47321;
    private static final int TAILLE_MAX = 120 * 1000 * 1000;
    private final SecretKeySpec cle;
    private final Traitement traitement;
    private final ExecutorService fils = Executors.newFixedThreadPool(4);
    private ServerSocket ecoute;
    private volatile boolean fini;

    Serveur(String cleHex, Traitement t) {
        byte[] k = new byte[32];
        for (int i = 0; i < 32; i++) k[i] = (byte) Integer.parseInt(cleHex.substring(2 * i, 2 * i + 2), 16);
        cle = new SecretKeySpec(k, "AES");
        traitement = t;
    }

    void demarrer() throws Exception {
        ecoute = new ServerSocket();
        ecoute.setReuseAddress(true);
        ecoute.bind(new InetSocketAddress(PORT), 16);
        Thread t = new Thread(() -> {
            while (!fini) {
                try {
                    final Socket s = ecoute.accept();
                    fils.execute(() -> servir(s));
                } catch (Exception e) {
                    if (!fini) try { Thread.sleep(300); } catch (InterruptedException x) { return; }
                }
            }
        }, "liaison-pc");
        t.setDaemon(true);
        t.start();
    }

    void arreter() {
        fini = true;
        try { ecoute.close(); } catch (Exception ignore) { /* déjà fermé */ }
        fils.shutdownNow();
    }

    private static String ligne(InputStream in) throws Exception {
        StringBuilder b = new StringBuilder();
        int c;
        while ((c = in.read()) >= 0 && c != '\n') { if (c != '\r') b.append((char) c); if (b.length() > 4096) throw new Exception("entête"); }
        return b.toString();
    }

    private void servir(Socket s) {
        try {
            s.setSoTimeout(20000);
            InputStream in = new BufferedInputStream(s.getInputStream(), 65536);
            if (!ligne(in).startsWith("POST /amasso ")) { repondre(s, 404, new byte[0]); return; }
            int n = -1, entetes = 0;
            String l;
            while (!(l = ligne(in)).isEmpty() && entetes++ < 60) if (l.toLowerCase(java.util.Locale.ROOT).startsWith("content-length:")) n = Integer.parseInt(l.substring(15).trim());
            if (n < 29 || n > TAILLE_MAX) { repondre(s, 400, new byte[0]); return; }
            // lecture au fil de l'eau : rien n'est réservé sur la seule foi de la taille annoncée
            ByteArrayOutputStream o = new ByteArrayOutputStream(Math.min(n, 65536));
            byte[] tampon = new byte[65536];
            while (o.size() < n) { int q = in.read(tampon, 0, Math.min(tampon.length, n - o.size())); if (q < 0) return; o.write(tampon, 0, q); }
            String demande;
            try { demande = dechiffrer(o.toByteArray()); } catch (Exception e) { repondre(s, 403, new byte[0]); return; }
            String r = traitement.traiter(demande);
            if (r == null) repondre(s, 503, new byte[0]); else repondre(s, 200, chiffrer(r));
        } catch (Exception ignore) {
            // appel interrompu : l'ordinateur réessaiera
        } finally {
            try { s.close(); } catch (Exception ignore) { /* rien */ }
        }
    }

    private static void repondre(Socket s, int code, byte[] corps) throws Exception {
        OutputStream o = s.getOutputStream();
        o.write(("HTTP/1.1 " + code + " R\r\nContent-Type: application/octet-stream\r\nContent-Length: " + corps.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        o.write(corps);
        o.flush();
    }

    private byte[] chiffrer(String t) throws Exception {
        byte[] iv = new byte[12];
        new SecureRandom().nextBytes(iv);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, cle, new GCMParameterSpec(128, iv));
        byte[] x = c.doFinal(t.getBytes(StandardCharsets.UTF_8)), r = Arrays.copyOf(iv, 12 + x.length);
        System.arraycopy(x, 0, r, 12, x.length);
        return r;
    }

    private String dechiffrer(byte[] b) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, cle, new GCMParameterSpec(128, b, 0, 12));
        return new String(c.doFinal(b, 12, b.length - 12), StandardCharsets.UTF_8);
    }
}
