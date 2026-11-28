import { describe, expect, it } from "vitest";
import { calculatePendingStopActions, calculateSeatAvailability } from "../src/operator-dashboard-service.js";

describe("operator dashboard seat availability", () => {
  const stops = [{ sequence: 1 }, { sequence: 2 }, { sequence: 3 }];

  it("reports the tightest leg before the journey starts and allows adjacent-leg seat reuse", () => {
    const result = calculateSeatAvailability(stops, [
      { seatId: "seat-1", fromSequence: 1, toSequence: 3 },
      { seatId: "seat-2", fromSequence: 1, toSequence: 2 },
      { seatId: "seat-2", fromSequence: 2, toSequence: 3 },
    ], 42, null);

    expect(result).toEqual({ reservedSeats: 2, availableSeats: 40, scope: "tightest-route-leg" });
  });

  it("reports availability only for the current leg after departure", () => {
    const result = calculateSeatAvailability(stops, [
      { seatId: "seat-1", fromSequence: 1, toSequence: 2 },
      { seatId: "seat-2", fromSequence: 2, toSequence: 3 },
    ], 42, 2);

    expect(result).toEqual({ reservedSeats: 1, availableSeats: 41, scope: "current-leg" });
  });

  it("does not count one seat more than once on the same leg", () => {
    const result = calculateSeatAvailability(stops, [
      { seatId: "seat-1", fromSequence: 1, toSequence: 3 },
      { seatId: "seat-1", fromSequence: 1, toSequence: 2 },
    ], 42, null);

    expect(result.reservedSeats).toBe(1);
    expect(result.availableSeats).toBe(41);
  });
});


describe("operator dashboard pending stop actions", () => {
  it("counts unresolved boardings and disembarkations at the current stop", () => {
    expect(calculatePendingStopActions([
      { status: "CONFIRMED" as never, originSequence: 2, destinationSequence: 4 },
      { status: "CHECKED_IN" as never, originSequence: 2, destinationSequence: 3 },
      { status: "BOARDED" as never, originSequence: 1, destinationSequence: 2 },
      { status: "BOARDED" as never, originSequence: 1, destinationSequence: 4 },
      { status: "NO_SHOW" as never, originSequence: 2, destinationSequence: 4 },
    ], 2)).toEqual({ pendingBoardings: 2, pendingDisembarkations: 1 });
  });

  it("returns no pending stop actions before the journey reaches a stop", () => {
    expect(calculatePendingStopActions([
      { status: "CONFIRMED" as never, originSequence: 1, destinationSequence: 3 },
    ], null)).toEqual({ pendingBoardings: 0, pendingDisembarkations: 0 });
  });
});
