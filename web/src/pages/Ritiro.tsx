import { useEffect, useRef, useState } from "react";
import { callFn, euro } from "../lib/api";
import { Alert, Card, Page, useAction } from "../components/ui";

interface Pickup { order_id: string; number: number; customer_name: string | null; total_cents: number; items: { name: string; lot: string; quantity: number }[] }

// Lettore QR del browser (Chrome/Edge/Android; su iPhone si scrive il codice)
type Detector = { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> };
const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;

export default function Ritiro() {
  const [code, setCode] = useState("");
  const [order, setOrder] = useState<Pickup | null>(null);
  const [done, setDone] = useState<Pickup | null>(null);
  const [scanning, setScanning] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const { busy, error, setError, run } = useAction();

  const lookup = (c: string) => run(async () => {
    setDone(null);
    const r = await callFn<{ order: Pickup }>("collect-order", { code: c });
    setOrder(r.order);
  });
  const confirm = () => run(async () => {
    await callFn("collect-order", { code, confirm: true });
    setDone(order); setOrder(null); setCode("");
  });

  useEffect(() => {
    if (!scanning || !BD) return;
    let stream: MediaStream | null = null; let stop = false;
    const det = new BD({ formats: ["qr_code"] });
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (!video.current) return;
        video.current.srcObject = stream; await video.current.play();
        while (!stop) {
          const found = await det.detect(video.current).catch(() => []);
          if (found[0]?.rawValue) { setCode(found[0].rawValue); setScanning(false); lookup(found[0].rawValue); break; }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch { setError("Non riesco ad aprire la fotocamera: scrivi il codice a mano."); setScanning(false); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanning]);

  return (
    <Page title="Ritiro al banco" sub="Leggi il QR dal telefono del cliente o scrivi il codice. La carta viene addebitata solo quando confermi la consegna.">
      <Card>
        <form className="row" onSubmit={(e) => { e.preventDefault(); lookup(code); }}>
          <input className="code-input" placeholder="ABCD-1234" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoFocus aria-label="Codice di ritiro" />
          <button className="btn" disabled={busy || code.replace(/\W/g, "").length < 8}>Cerca</button>
          {BD && <button type="button" className="btn btn-ghost" onClick={() => setScanning(!scanning)}>{scanning ? "Chiudi fotocamera" : "Leggi QR"}</button>}
        </form>
        {scanning && <video ref={video} className="scanner" muted playsInline />}
        {error && <Alert kind="error">{error}</Alert>}
      </Card>

      {order && (
        <Card title={`Ordine C-${order.number} · ${order.customer_name ?? "Cliente"}`}>
          <ul className="items">{order.items.map((i, k) => <li key={k}><span><strong>{i.quantity} ×</strong> {i.name}</span><span className="muted small">lotto {i.lot || "—"}</span></li>)}</ul>
          <p>Totale da addebitare: <strong>{euro(order.total_cents)}</strong> (già pagato online, nessun incasso in cassa).</p>
          <Alert kind="info">Consegna i prodotti del lotto indicato, poi conferma. Lo scontrino si emette come di consueto per una vendita già pagata con carta.</Alert>
          <div className="row">
            <button className="btn" disabled={busy} onClick={confirm}>{busy ? "Addebito in corso…" : "Conferma consegna"}</button>
            <button className="btn-link" onClick={() => setOrder(null)}>Annulla</button>
          </div>
        </Card>
      )}
      {done && <Alert kind="ok">Ordine C-{done.number} consegnato e addebitato ({euro(done.total_cents)}).</Alert>}
    </Page>
  );
}
