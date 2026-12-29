package com.ankistreak.blood;

import java.io.IOException;
import java.nio.file.*;
import java.util.concurrent.*;
import static java.nio.charset.StandardCharsets.UTF_8;

final class Journey {
    static native long newModel();
    static native byte[] step(long state, byte[] command, byte[] value);
    private record Event(long id, String op, String body) {}
    private final BlockingQueue<Event> events = new ArrayBlockingQueue<>(8);
    private final long state = newModel();
    private final Path scratch;
    private final DeviceSync phone;
    private final Path desktop;
    private long epoch;
    private Journey(Path root) {
        scratch = root.resolve("android");
        desktop = root.resolve("linux");
        phone = new DeviceSync(scratch.toString().getBytes(UTF_8), (id, op, body) -> events.offer(new Event(id, op, body)));
    }
    private String[] act(String op, String value) {
        return new String(step(state, op.getBytes(UTF_8), value.getBytes(UTF_8)), UTF_8).split("\n", 3);
    }
    private String[] expect(String op) throws Exception {
        Event e = events.poll(8, TimeUnit.SECONDS);
        assert e != null && e.id == epoch && e.op.equals(op) : "Wanted "+op+", received "+(e==null ? "timeout" : e.op);
        return act(e.op, e.body);
    }
    private void send(String[] reply, String kind) {
        assert reply[0].equals(kind) : "Wanted "+kind+", received "+reply[0];
        assert Long.parseLong(reply[1]) == epoch;
        assert !reply[2].contains("phone-only") && !reply[2].contains("desktop-only");
        phone.send(epoch, kind.equals("deviceFiles"), reply[2].getBytes(UTF_8));
    }
    private String waitFile(String name) throws Exception {
        var path = desktop.resolve(name);
        for (int i=0; i<2000 && !Files.exists(path); i++) Thread.sleep(5);
        return Files.readString(path);
    }
    private void run() throws Exception {
        String invitation = waitFile("invite");
        String[] open = act("open", invitation);
        assert open[0].equals("deviceOpen") && open[2].equals(invitation);
        epoch = Long.parseLong(open[1]);
        phone.open(epoch, new DeviceLink(invitation, 10000));
        assert expect("check")[0].equals(waitFile("check"));
        send(act("confirm", ""), "deviceSend");
        assert expect("frame")[0].equals("ready");
        Path theme = Path.of("characters/custom-00112233445566778899aabbccddeeff");
        for (boolean commit : new boolean[]{false,true}) {
            assert expect("frame")[0].equals("review");
            assert !Files.exists(scratch.resolve(theme));
            send(act("apply", ""), "deviceSend");
            String[] save = expect("data");
            assert save[0].equals("saveDevice");
            assert save[2].contains("phone-only") && !save[2].contains("desktop-only") && save[2].contains("Orbit");
            assert save[1].contains("\"transparency\":30") && !save[1].contains("desktop-agent");
            boolean saved = phone.commit(epoch, save[1].getBytes(UTF_8), () -> {
                if (!commit) return false;
                try { Files.writeString(scratch.resolve("state.json"),save[2]); return true; }
                catch (IOException failure) { throw new AssertionError(failure); }
            });
            assert saved == commit;
            assert Files.exists(scratch.resolve(theme)) == commit;
            send(act(saved ? "saved" : "failed", ""), "deviceSend");
        }
        for (String mood : new String[]{"waiting.rgba","happy.rgba"}) {
            assert Files.mismatch(scratch.resolve(theme).resolve(mood), desktop.resolve(theme).resolve(mood)) == -1;
        }
        for (String result : new String[]{"ready", "sent"}) {
            send(act("edit", ""), "deviceSend");
            send(expect("frame"), "deviceFiles");
            String response = expect("frame")[0];
            assert response.equals(result) : "Return transfer failed: "+response;
        }
        var stop = act("stop", "");
        assert stop[0].equals("deviceStop");
        phone.stop(epoch);
        assert !phone.current(epoch);
        String stored = waitFile("desktop-blood.json");
        assert stored.contains("desktop-only") && !stored.contains("phone-only") && stored.contains("\"transparency\":43");
        System.out.println("PASS: verified matching check, failed local commit rolled back, fresh review, both files byte-exact, competing Linux edit retained, approved Android retry saved, revoked.");
    }
    public static void main(String[] args) throws Exception {
        System.load(args[0]);
        try { new Journey(Path.of(args[1])).run(); }
        catch(Throwable failure) { failure.printStackTrace(); System.exit(1); }
        System.exit(0);
    }
}
