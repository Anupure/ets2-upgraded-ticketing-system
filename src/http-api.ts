import type { Db } from "./booking-service.js";
import { checkIn, confirmBoarding, getSeatMap, purchaseTicket } from "./booking-service.js";
import { disembarkPassenger, markNoShow } from "./passenger-lifecycle-service.js";
import { getOperatorDashboard, getPassengerManifest } from "./operator-dashboard-service.js";
import {
  arriveAtStop,
  closeBooking,
  completeJourneyAtFinalStop,
  departStop,
  openBoardingAtStop,
} from "./journey-stop-service.js";
import { BookingError } from "./errors.js";
import { completePassengerProfile } from "./profile-service.js";

export interface ApiSession {
  /** Must come from a verified, server-side authentication session. */
  userId: string;
}

export interface ApiRequest {
  method: string;
  url: string;
  headers?: Readonly<Record<string, string | undefined>>;
  /** The hosting adapter must parse JSON; this dispatcher validates its shape. */
  body?: unknown;
}

export interface ApiResponse {
  status: number;
  body: Record<string, unknown>;
}

export interface ApiDependencies {
  db: Db;
  /** Return null for anonymous requests. Never derive this from request body or query. */
  getSession(request: ApiRequest): Promise<ApiSession | null>;
}

const jsonSafe = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (_key, item: unknown) =>
    typeof item === "bigint" ? item.toString() : item,
  )) as unknown;

function response(status: number, body: Record<string, unknown>): ApiResponse {
  return { status, body: jsonSafe(body) as Record<string, unknown> };
}

function header(request: ApiRequest, name: string): string | undefined {
  const entry = Object.entries(request.headers ?? {}).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return entry?.[1];
}

function objectBody(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function mapError(error: unknown): ApiResponse {
  if (error instanceof BookingError) {
    const statusByCode: Record<string, number> = {
      USER_UNAVAILABLE: 403,
      INVALID_USERNAME: 400,
      USERNAME_TAKEN: 409,
      AVATAR_UNAVAILABLE: 400,
      WALLET_NOT_FOUND: 409,
      JOURNEY_NOT_OPEN: 409,
      INVALID_SEGMENT: 400,
      SEAT_UNAVAILABLE: 409,
      INSUFFICIENT_TOKENS: 409,
      ACTIVE_TICKET_EXISTS: 409,
      TICKET_NOT_FOUND: 404,
      CHECK_IN_CLOSED: 409,
      ALREADY_CHECKED_IN: 409,
      IDEMPOTENCY_CONFLICT: 409,
      BOARDING_NOT_ALLOWED: 409,
      OPERATOR_REQUIRED: 403,
    };
    return response(statusByCode[error.code] ?? 400, {
      error: { code: error.code, message: error.message },
    });
  }
  if (error instanceof RangeError) {
    return response(400, { error: { code: "INVALID_REQUEST", message: error.message } });
  }
  // Do not leak SQL, Prisma metadata, stack traces or secrets to API clients.
  return response(500, { error: { code: "INTERNAL_ERROR", message: "An unexpected server error occurred." } });
}

/**
 * Framework-neutral HTTP API dispatcher. Mount this behind a Next.js route
 * handler or another HTTP adapter. Authentication is injected so the API
 * never trusts browser-supplied user IDs or roles.
 */
export function createApiHandler({ db, getSession }: ApiDependencies) {
  return async function handleApiRequest(request: ApiRequest): Promise<ApiResponse> {
    try {
      const url = new URL(request.url, "http://localhost");
      const method = request.method.toUpperCase();
      const path = url.pathname.replace(/\/$/, "") || "/";
      const session = await getSession(request);

      const requiresCompletedProfile =
        /^\/api\/journeys\/[^/]+\/tickets$/.test(path) ||
        path.startsWith("/api/tickets/") ||
        path.startsWith("/api/operator/") ||
        path === "/api/me/wallet";
      if (session && requiresCompletedProfile) {
        const profileState = await db.user.findUnique({
          where: { id: session.userId },
          select: { status: true, profileCompletedAt: true },
        });
        if (profileState && profileState.status !== "ACTIVE") {
          return response(403, { error: { code: "USER_UNAVAILABLE", message: "User is unavailable." } });
        }
        if (profileState && !profileState.profileCompletedAt) {
          return response(403, { error: { code: "PROFILE_INCOMPLETE", message: "Complete your passenger profile before continuing." } });
        }
      }

      if (path === "/api/me/profile" && method === "GET") {
        if (!session) return response(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to view your profile." } });
        const user = await db.user.findUnique({
          where: { id: session.userId },
          select: {
            status: true,
            username: true,
            displayName: true,
            avatarId: true,
            profileCompletedAt: true,
          },
        });
        if (!user || user.status !== "ACTIVE") {
          return response(403, { error: { code: "USER_UNAVAILABLE", message: "User is unavailable." } });
        }
        const avatars = await db.avatar.findMany({
          where: { isActive: true },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          select: { id: true, name: true, imageUrl: true },
        });
        return response(200, {
          profile: {
            username: user.username,
            displayName: user.displayName,
            avatarId: user.avatarId,
            profileCompletedAt: user.profileCompletedAt,
          },
          avatars,
        });
      }

      if (path === "/api/me/profile" && method === "PATCH") {
        if (!session) return response(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to complete your profile." } });
        const body = objectBody(request.body);
        if (!body || !hasOnlyKeys(body, ["username", "avatarId"]) ||
            typeof body.username !== "string" || typeof body.avatarId !== "string") {
          return response(400, { error: { code: "INVALID_BODY", message: "Provide username and avatarId only." } });
        }
        const profile = await completePassengerProfile(db, session.userId, {
          username: body.username,
          avatarId: body.avatarId,
        });
        return response(200, { profile });
      }

      if (method === "GET" && path === "/api/journeys/active") {
        const journey = await db.journey.findFirst({
          where: { status: { in: ["BOOKING_OPEN", "BOARDING", "IN_PROGRESS", "PAUSED"] } },
          orderBy: { createdAt: "desc" },
          select: {
            id: true, journeyNumber: true, name: true, description: true,
            status: true, ticketPrice: true, currentStopSequence: true,
            departureAt: true, startedAt: true,
            stops: { orderBy: { sequence: "asc" }, select: {
              id: true, sequence: true, name: true, locationDescription: true,
              status: true, arrivalAt: true, departedAt: true,
            } },
          },
        });
        return response(200, { journey });
      }

      const seatMatch = path.match(/^\/api\/journeys\/([^/]+)\/seats$/);
      if (method === "GET" && seatMatch) {
        const journeyId = seatMatch[1]!;
        if (!isUuid(journeyId)) return response(400, { error: { code: "INVALID_ID", message: "Invalid journey ID." } });
        const fromRaw = url.searchParams.get("from");
        const toRaw = url.searchParams.get("to");
        if ((fromRaw === null) !== (toRaw === null)) {
          return response(400, { error: { code: "INVALID_SEGMENT", message: "Both from and to are required together." } });
        }
        const from = fromRaw === null ? undefined : Number(fromRaw);
        const to = toRaw === null ? undefined : Number(toRaw);
        if ((from !== undefined && !Number.isInteger(from)) || (to !== undefined && !Number.isInteger(to))) {
          return response(400, { error: { code: "INVALID_SEGMENT", message: "from and to must be integers." } });
        }
        return response(200, { seats: await getSeatMap(db, journeyId, from, to) });
      }

      const purchaseMatch = path.match(/^\/api\/journeys\/([^/]+)\/tickets$/);
      if (method === "POST" && purchaseMatch) {
        if (!isUuid(purchaseMatch[1])) return response(400, { error: { code: "INVALID_ID", message: "Invalid journey ID." } });
        if (!session) return response(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to purchase a ticket." } });
        const body = objectBody(request.body);
        if (!body || !hasOnlyKeys(body, ["originStopId", "destinationStopId", "seatNumber"]) ||
            !isUuid(body.originStopId) ||
            !isUuid(body.destinationStopId) || typeof body.seatNumber !== "string" ||
            body.seatNumber.length < 1 || body.seatNumber.length > 10) {
          return response(400, { error: { code: "INVALID_BODY", message: "Provide originStopId, destinationStopId and seatNumber only." } });
        }
        const idempotencyKey = header(request, "Idempotency-Key");
        if (!idempotencyKey || idempotencyKey.length > 140) {
          return response(400, { error: { code: "IDEMPOTENCY_KEY_REQUIRED", message: "Provide a stable Idempotency-Key header." } });
        }
        const journey = await db.journey.findUnique({
          where: { id: purchaseMatch[1] }, select: { ticketPrice: true },
        });
        if (!journey) return response(404, { error: { code: "JOURNEY_NOT_FOUND", message: "Journey not found." } });
        const result = await purchaseTicket(db, {
          userId: session.userId,
          journeyId: purchaseMatch[1]!,
          originStopId: body.originStopId,
          destinationStopId: body.destinationStopId,
          seatNumber: body.seatNumber,
          idempotencyKey,
          expectedPrice: journey.ticketPrice,
        });
        return response(result.replayed ? 200 : 201, {
          ticket: {
            id: result.ticket.id,
            ticketNumber: result.ticket.ticketNumber,
            status: result.ticket.status,
            pricePaid: result.ticket.pricePaid.toString(),
            purchasedAt: result.ticket.purchasedAt,
          },
          replayed: result.replayed,
        });
      }

      if (method === "POST" && path === "/api/operator/journeys") {
        if (!session) return response(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to create a journey." } });
        const body = objectBody(request.body);
        if (!body || !hasOnlyKeys(body, ["name", "description", "ticketPrice", "departureAt", "stops"])) {
          return response(400, { error: { code: "INVALID_BODY", message: "Provide journey name, ticket price, optional description/departure, and stops." } });
        }
        const name = typeof body.name === "string" ? body.name.trim() : "";
        const description = typeof body.description === "string" ? body.description.trim() : null;
        const ticketPrice = typeof body.ticketPrice === "number" && Number.isSafeInteger(body.ticketPrice) ? body.ticketPrice : NaN;
        const departureAt = body.departureAt === null || body.departureAt === undefined || body.departureAt === ""
          ? null : new Date(String(body.departureAt));
        const stops = body.stops;
        if (!name || name.length > 120 || !Number.isSafeInteger(ticketPrice) || ticketPrice < 1 ||
            (description !== null && description.length > 2000) ||
            (departureAt && Number.isNaN(departureAt.getTime())) ||
            !Array.isArray(stops) || stops.length < 2 || stops.length > 30 ||
            stops.some((stop) => typeof stop !== "string" || !stop.trim() || stop.trim().length > 120)) {
          return response(400, { error: { code: "INVALID_JOURNEY", message: "Enter a journey name, positive whole-token price and 2–30 valid stop names." } });
        }
        const result = await db.$transaction(async (tx) => {
          const actor = await tx.user.findUnique({ where: { id: session.userId }, select: { role: true, status: true } });
          if (!actor || actor.status !== "ACTIVE" || (actor.role !== "OPERATOR" && actor.role !== "ADMIN")) {
            throw new BookingError("OPERATOR_REQUIRED", "Only active operators and administrators can create journeys.");
          }
          let layout = await tx.busLayout.findFirst({
            where: { isActive: true, capacity: 42 },
            orderBy: { createdAt: "asc" },
            select: { id: true, _count: { select: { seats: true } } },
          });
          if (!layout || layout._count.seats !== 42) {
            const created = await tx.busLayout.create({
              data: {
                name: "Standard 42-seat coach",
                capacity: 42,
                layout: { rows: 11, columns: 5, aisleAfterColumn: 2 },
                seats: { create: Array.from({ length: 42 }, (_, index) => ({
                  seatNumber: String(index + 1),
                  rowNumber: Math.floor(index / 4) + 1,
                  columnNumber: (index % 4) + (index % 4 >= 2 ? 2 : 1),
                  seatType: "STANDARD",
                  isBookable: true,
                })) },
              },
              select: { id: true },
            });
            layout = { id: created.id, _count: { seats: 42 } };
          }
          const journey = await tx.journey.create({
            data: {
              name,
              description,
              ticketPrice: BigInt(ticketPrice),
              departureAt,
              busLayoutId: layout.id,
              createdBy: session.userId,
              status: "DRAFT",
              stops: { create: stops.map((stop, index) => ({ name: stop.trim(), sequence: index + 1 })) },
            },
            include: { stops: { orderBy: { sequence: "asc" } } },
          });
          await tx.journeyEvent.create({
            data: { journeyId: journey.id, actorId: session.userId, eventType: "journey.created", payload: { stopCount: stops.length } },
          });
          return journey;
        });
        return response(201, { journey: result });
      }

      const checkInMatch = path.match(/^\/api\/tickets\/([^/]+)\/check-in$/);
      if (method === "POST" && checkInMatch) {
        if (!session) return response(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to check in." } });
        if (!isUuid(checkInMatch[1])) return response(400, { error: { code: "INVALID_ID", message: "Invalid ticket ID." } });
        const result = await checkIn(db, session.userId, checkInMatch[1]);
        return response(200, { ticket: result.ticket, alreadyCheckedIn: result.alreadyCheckedIn });
      }

      const operatorTicketMatch = path.match(/^\/api\/operator\/tickets\/([^/]+)\/(board|disembark|no-show)$/);
      if (method === "POST" && operatorTicketMatch) {
        if (!session) return response(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to perform this action." } });
        if (!isUuid(operatorTicketMatch[1])) return response(400, { error: { code: "INVALID_ID", message: "Invalid ticket ID." } });
        const ticketId = operatorTicketMatch[1];
        const action = operatorTicketMatch[2];
        if (action === "board") return response(200, await confirmBoarding(db, session.userId, ticketId));
        if (action === "disembark") return response(200, await disembarkPassenger(db, session.userId, ticketId));
        return response(200, await markNoShow(db, session.userId, ticketId));
      }

      const dashboardMatch = path.match(/^\/api\/operator\/journeys\/([^/]+)\/dashboard$/);
      if (method === "GET" && dashboardMatch) {
        if (!session) return response(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to view the operator dashboard." } });
        if (!isUuid(dashboardMatch[1])) return response(400, { error: { code: "INVALID_ID", message: "Invalid journey ID." } });
        return response(200, { dashboard: await getOperatorDashboard(db, session.userId, dashboardMatch[1]) });
      }

      const manifestMatch = path.match(/^\/api\/operator\/journeys\/([^/]+)\/stops\/([^/]+)\/manifest$/);
      if (method === "GET" && manifestMatch) {
        if (!session) return response(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to view the passenger manifest." } });
        if (!isUuid(manifestMatch[1]) || !isUuid(manifestMatch[2])) return response(400, { error: { code: "INVALID_ID", message: "Invalid journey or stop ID." } });
        return response(200, { manifest: await getPassengerManifest(db, session.userId, manifestMatch[1], manifestMatch[2]) });
      }

      const openBookingMatch = path.match(/^\/api\/operator\/journeys\/([^/]+)\/open-booking$/);
      if (method === "POST" && openBookingMatch) {
        if (!session) return response(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to open ticket sales." } });
        if (!isUuid(openBookingMatch[1])) return response(400, { error: { code: "INVALID_ID", message: "Invalid journey ID." } });
        const journey = await db.$transaction(async (tx) => {
          const actor = await tx.user.findUnique({ where: { id: session.userId }, select: { role: true, status: true } });
          if (!actor || actor.status !== "ACTIVE" || (actor.role !== "OPERATOR" && actor.role !== "ADMIN")) {
            throw new BookingError("OPERATOR_REQUIRED", "Only active operators and administrators can open ticket sales.");
          }
          const current = await tx.journey.findUnique({
            where: { id: openBookingMatch[1]! },
            include: { stops: { orderBy: { sequence: "asc" } }, busLayout: { include: { _count: { select: { seats: true } } } } },
          });
          if (!current) throw new BookingError("JOURNEY_NOT_OPEN", "Journey not found.");
          if (current.status !== "DRAFT" && current.status !== "SCHEDULED") {
            throw new BookingError("BOARDING_NOT_ALLOWED", "Only a draft or scheduled journey can open ticket sales.");
          }
          if (current.stops.length < 2 || current.busLayout._count.seats !== 42) {
            throw new BookingError("INVALID_SEGMENT", "Journey must have at least two stops and a complete 42-seat coach layout.");
          }
          const updated = await tx.journey.update({
            where: { id: current.id }, data: { status: "BOOKING_OPEN" },
            include: { stops: { orderBy: { sequence: "asc" } } },
          });
          await tx.journeyEvent.create({
            data: { journeyId: current.id, actorId: session.userId, eventType: "journey.booking_opened", payload: {} },
          });
          return updated;
        });
        return response(200, { journey });
      }

      const journeyAction = path.match(/^\/api\/operator\/journeys\/([^/]+)\/(close-booking|complete)$/);
      if (method === "POST" && journeyAction) {
        if (!session) return response(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to control the journey." } });
        if (!isUuid(journeyAction[1])) return response(400, { error: { code: "INVALID_ID", message: "Invalid journey ID." } });
        const [, journeyId, action] = journeyAction;
        if (action === "close-booking") return response(200, await closeBooking(db, session.userId, journeyId!));
        return response(200, await completeJourneyAtFinalStop(db, session.userId, journeyId!));
      }

      const stopAction = path.match(/^\/api\/operator\/journeys\/([^/]+)\/stops\/([^/]+)\/(arrive|open-boarding|depart)$/);
      if (method === "POST" && stopAction) {
        if (!session) return response(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to control journey stops." } });
        if (!isUuid(stopAction[1]) || !isUuid(stopAction[2])) return response(400, { error: { code: "INVALID_ID", message: "Invalid journey or stop ID." } });
        const [, journeyId, stopId, action] = stopAction;
        if (action === "arrive") return response(200, await arriveAtStop(db, session.userId, journeyId!, stopId!));
        if (action === "open-boarding") return response(200, await openBoardingAtStop(db, session.userId, journeyId!, stopId!));
        return response(200, await departStop(db, session.userId, journeyId!, stopId!));
      }

      if (method === "GET" && path === "/api/me/wallet") {
        if (!session) return response(401, { error: { code: "UNAUTHENTICATED", message: "Sign in to view your wallet." } });
        const user = await db.user.findUnique({ where: { id: session.userId }, select: { id: true, status: true } });
        if (!user || user.status !== "ACTIVE") return response(403, { error: { code: "USER_UNAVAILABLE", message: "User is unavailable." } });
        const wallet = await db.wallet.findUnique({ where: { userId: session.userId }, select: { balance: true } });
        if (!wallet) return response(404, { error: { code: "WALLET_NOT_FOUND", message: "Wallet has not been provisioned." } });
        return response(200, { balance: wallet.balance.toString() });
      }

      return response(404, { error: { code: "NOT_FOUND", message: "API route not found." } });
    } catch (error) {
      return mapError(error);
    }
  };
}
