"use client";

import { useEffect, useRef, useState } from "react";

type Stop = { id: string; sequence: number; name: string };
type Seat = { seatNumber: string; row: number; column: number; seatType: string; bookable: boolean; state: string; passenger: { displayName: string; avatarUrl: string | null } | null };

export function BookingPanel({ journeyId, stops, initialSeats, signedIn, canBook, hasActiveTicket, initialTokenBalance, ticketPrice }: {
  journeyId: string; stops: Stop[]; initialSeats: Seat[]; signedIn: boolean; canBook: boolean; hasActiveTicket: boolean;
  initialTokenBalance: string | null; ticketPrice: string;
}) {
  const [originId, setOriginId] = useState(stops[0]?.id ?? "");
  const [destinationId, setDestinationId] = useState(stops[1]?.id ?? "");
  const [seats, setSeats] = useState(initialSeats);
  const [selectedSeat, setSelectedSeat] = useState("");
  const [loadingSeats, setLoadingSeats] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState(hasActiveTicket ? "You already have an active ticket for this journey." : "");
  const [bookingConfirmed, setBookingConfirmed] = useState(hasActiveTicket);
  const startingBalance = initialTokenBalance === null ? null : Number(initialTokenBalance);
  const idempotencyKey = useRef<string | null>(null);
  const origin = stops.find(stop => stop.id === originId);
  const destination = stops.find(stop => stop.id === destinationId);

  useEffect(() => {
    if (bookingConfirmed || !origin || !destination || destination.sequence <= origin.sequence) return;
    const controller = new AbortController();
    setLoadingSeats(true);
    fetch(`/api/journeys/${journeyId}/seats?from=${origin.sequence}&to=${destination.sequence}`, { signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message || "Could not load seats.");
        setSeats(data.seats as Seat[]);
        setSelectedSeat("");
      })
      .catch(error => { if (error.name !== "AbortError") setMessage(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoadingSeats(false); });
    return () => controller.abort();
  }, [journeyId, originId, destinationId, bookingConfirmed]);

  function changeRoute(kind: "origin" | "destination", value: string) {
    idempotencyKey.current = null;
    setMessage("");
    if (kind === "origin") {
      setOriginId(value);
      const nextOrigin = stops.find(stop => stop.id === value);
      const currentDestination = stops.find(stop => stop.id === destinationId);
      if (nextOrigin && currentDestination && currentDestination.sequence <= nextOrigin.sequence) {
        setDestinationId(stops.find(stop => stop.sequence > nextOrigin.sequence)?.id ?? "");
      }
    } else setDestinationId(value);
    setSelectedSeat("");
  }

  async function purchase() {
    if (!canBook || bookingConfirmed) return;
    if (!signedIn) { window.location.href = "/sign-in"; return; }
    if (!origin || !destination || !selectedSeat) return;
    setSubmitting(true);
    setMessage("");
    idempotencyKey.current ??= crypto.randomUUID();
    try {
      const response = await fetch(`/api/journeys/${journeyId}/tickets`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey.current },
        body: JSON.stringify({ originStopId: originId, destinationStopId: destinationId, seatNumber: selectedSeat }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Booking failed.");
      setMessage(`Ticket ${data.ticket.ticketNumber} confirmed. Your seat is reserved.`);
      setBookingConfirmed(true);
      if (startingBalance !== null) {
        window.dispatchEvent(new CustomEvent("wallet:balance-updated", { detail: { balance: Math.max(0, startingBalance - Number(ticketPrice)) } }));
      }
      idempotencyKey.current = null;
      const refresh = await fetch(`/api/journeys/${journeyId}/seats?from=${origin.sequence}&to=${destination.sequence}`);
      if (refresh.ok) setSeats((await refresh.json()).seats as Seat[]);
      setSelectedSeat("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Booking failed. Retry using the same selection.");
    } finally {
      setSubmitting(false);
    }
  }

  // The first and last journey stops are fixed route boundaries.
  const firstStop = stops[0];
  const lastStop = stops[stops.length - 1];
  const originOptions = stops.filter(stop => stop.id !== lastStop?.id);
  const destinationOptions = stops.filter(stop =>
    stop.id !== firstStop?.id && (!origin || stop.sequence > origin.sequence),
  );
  const seatRows = Array.from(
    seats.reduce((rows, seat) => {
      const row = rows.get(seat.row) ?? [];
      row.push(seat);
      rows.set(seat.row, row);
      return rows;
    }, new Map<number, Seat[]>()),
  ).sort(([a], [b]) => a - b);
  return (
    <section className="booking-panel">
      <div className="booking-controls">
        <label>Board at<select disabled={bookingConfirmed} value={originId} onChange={event => changeRoute("origin", event.target.value)}>{originOptions.map(stop => <option key={stop.id} value={stop.id}>{stop.name}</option>)}</select></label>
        <label>Get off at<select disabled={bookingConfirmed} value={destinationId} onChange={event => changeRoute("destination", event.target.value)}>{destinationOptions.map(stop => <option key={stop.id} value={stop.id}>{stop.name}</option>)}</select></label>
      </div>
      <div className="seat-legend"><span><i className="legend-seat available" /> Available</span><span><i className="legend-seat booked" /> Reserved</span><span><i className="legend-seat occupied" /> Onboard</span></div>
      {loadingSeats ? <p className="muted">Updating seat availability…</p> : (
        <div className="bus-seat-map" aria-label="Bus seating layout">
          <div className="bus-front">
            <div className="bus-driver">
              <span className="bus-driver-wheel" aria-hidden="true">◉</span>
              <span>DRIVER</span>
              <small>LEFT-HAND DRIVE</small>
            </div>
            <div className="bus-front-label">FRONT OF BUS</div>
            <div className="bus-side-door bus-front-door" aria-label="Front passenger door">
              <span className="bus-side-door-icon" aria-hidden="true">⇵</span>
              <span>FRONT</span>
            </div>
          </div>
          <div className="bus-seat-rows">
            {seatRows.map(([rowNumber, rowSeats], rowIndex) => {
              const rightRowSeats = rowIndex < 5
                ? rowSeats
                : rowIndex === 5
                  ? []
                  : (seatRows[rowIndex - 1]?.[1] ?? []);
              return (
              <div className="bus-row-group" key={rowNumber}>
              <div className="bus-seat-row" aria-label={`Row ${rowNumber}`}>
                <div className="bus-seat-pair bus-seat-pair-left">
                  {rowSeats.filter(seat => seat.column <= 2).sort((a, b) => a.column - b.column).map(seat => (
                    <button
                      key={seat.seatNumber}
                      type="button"
                      disabled={bookingConfirmed || !seat.bookable || seat.state !== "AVAILABLE"}
                      aria-label={`Seat ${seat.seatNumber}, ${seat.state.toLowerCase()}`}
                      aria-pressed={selectedSeat === seat.seatNumber}
                      title={`Seat ${seat.seatNumber}: ${seat.state.toLowerCase()}`}
                      className={`seat-button seat-${seat.state.toLowerCase()} ${selectedSeat === seat.seatNumber ? "seat-selected" : ""}`}
                      onClick={() => { setSelectedSeat(seat.seatNumber); idempotencyKey.current = null; setMessage(""); }}
                    >
                      <span>{seat.seatNumber}</span>
                    </button>
                  ))}
                </div>
                <div className="bus-aisle" aria-hidden="true" />
                <div className="bus-seat-pair bus-seat-pair-right">
                  {rightRowSeats.filter(seat => seat.column > 2).sort((a, b) => a.column - b.column).map(seat => (
                    <button
                      key={seat.seatNumber}
                      type="button"
                      disabled={bookingConfirmed || !seat.bookable || seat.state !== "AVAILABLE"}
                      aria-label={`Seat ${seat.seatNumber}, ${seat.state.toLowerCase()}`}
                      aria-pressed={selectedSeat === seat.seatNumber}
                      title={`Seat ${seat.seatNumber}: ${seat.state.toLowerCase()}`}
                      className={`seat-button seat-${seat.state.toLowerCase()} ${selectedSeat === seat.seatNumber ? "seat-selected" : ""}`}
                      onClick={() => { setSelectedSeat(seat.seatNumber); idempotencyKey.current = null; setMessage(""); }}
                    >
                      <span>{seat.seatNumber}</span>
                    </button>
                  ))}
                </div>
                {rowIndex === 5 ? (
                  <div className="bus-side-door bus-middle-door" aria-label="Middle passenger door">
                    <span className="bus-side-door-icon" aria-hidden="true">⇵</span>
                    <span>MID</span>
                  </div>
                ) : <div className="bus-door-space" aria-hidden="true" />}
              </div>
              </div>
              );
            })}
          </div>
          <div className="bus-rear-label">REAR OF BUS</div>
        </div>
      )}
      <div className="booking-submit">
        <p>{selectedSeat ? `Seat ${selectedSeat} selected` : "Select an available seat"}</p>
        <button className="button button-primary" type="button" aria-disabled={!canBook || bookingConfirmed || !selectedSeat || !origin || !destination || submitting || loadingSeats} disabled={!canBook || bookingConfirmed || !selectedSeat || !origin || !destination || submitting || loadingSeats} onClick={purchase}>{bookingConfirmed ? "Booking confirmed" : !canBook ? "Ticketing closed" : submitting ? "Booking…" : signedIn ? "Confirm booking" : "Sign in to book"}</button>
      </div>
      {message ? <p className="booking-message" role="status">{message}</p> : null}
      {!canBook ? <p className="booking-disclaimer">Ticket purchases are available only while the operator has ticketing open.</p> : null}
      <p className="booking-disclaimer">A booking reserves your seat. Physical boarding is confirmed separately by the operator.</p>
    </section>
  );
}
