import { Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import Booking from '../models/Booking.model';
import Bus from '../models/Bus.model';
import Route from '../models/Route.model';
import { User } from '../models/User.model';
import Ticket from '../models/Ticket.model';

const getValidSeatNumbers = (capacity: number, layoutType: string) => {
  const layouts: Record<string, { left: number; right: number; aisle: boolean }> = {
    '2x2': { left: 2, right: 2, aisle: true },
    '1x2': { left: 1, right: 2, aisle: true },
    '2x1': { left: 2, right: 1, aisle: true },
    '1x3': { left: 1, right: 3, aisle: false },
    '3x1': { left: 3, right: 1, aisle: false },
  };
  const layout = layouts[layoutType];
  if (!layout || !Number.isInteger(capacity) || capacity < 1) return new Set<string>();

  const seatsPerRow = layout.left + layout.right;
  const extraLastRowSeat = layout.aisle && ['2x2', '1x2', '2x1'].includes(layoutType);
  const maxLastRow = seatsPerRow + (extraLastRowSeat ? 1 : 0);
  const seatNumbers = new Set<string>();
  let remaining = capacity;
  let rowIndex = 0;

  while (remaining > 0) {
    const rowSize = remaining <= maxLastRow ? remaining : seatsPerRow;
    for (let seatIndex = 1; seatIndex <= rowSize; seatIndex += 1) {
      seatNumbers.add(`${String.fromCharCode(65 + rowIndex)}${seatIndex}`);
    }
    remaining -= rowSize;
    rowIndex += 1;
  }

  return seatNumbers;
};

const getRouteFare = (route: Awaited<ReturnType<typeof Route.findOne>>, origin: string, destination: string) => {
  if (!route?.stops?.length || !route.segmentFares?.length) return null;

  const normalize = (value: string) => value.trim().toLowerCase();
  const stops = route.stops.map(normalize);
  const originIndex = stops.indexOf(normalize(origin));
  const destinationIndex = stops.indexOf(normalize(destination));
  if (originIndex < 0 || destinationIndex <= originIndex) return null;

  let totalFare = 0;
  for (let index = originIndex; index < destinationIndex; index += 1) {
    const fare = route.segmentFares.find(
      (segment) =>
        normalize(segment.from) === stops[index] &&
        normalize(segment.to) === stops[index + 1]
    )?.fare;
    if (typeof fare !== 'number' || !Number.isFinite(fare) || fare < 0) return null;
    totalFare += fare;
  }

  return totalFare;
};

const getUtcStartOfToday = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
};

const getConfirmedBookingsForUser = async (userId: string, journeyDateFilter: Record<string, Date>) => {
  return Booking.find({
    userId,
    status: 'confirmed',
    journeyDate: journeyDateFilter,
  }).sort({ journeyDate: 1, createdAt: -1 });
};

const getUtcDateRange = (dateValue: string) => {
  const parsedDate = new Date(`${dateValue}T00:00:00Z`);

  if (isNaN(parsedDate.getTime())) {
    return null;
  }

  const start = new Date(parsedDate);
  start.setUTCHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);

  return { start, end };
};

const generateBookingId = () => {
  const randomPart = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `BK${Date.now()}${randomPart}`;
};

export const createBooking = async (req: AuthRequest, res: Response) => {
  try {
    const { busNumber, origin, destination, time, seats, journeyDate, totalAmount } = req.body;

    if (!req.user?.uid) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    if (
      typeof busNumber !== 'string' ||
      !busNumber.trim() ||
      typeof origin !== 'string' ||
      !origin.trim() ||
      typeof destination !== 'string' ||
      !destination.trim() ||
      typeof time !== 'string' ||
      !time.trim() ||
      !Array.isArray(seats) ||
      seats.length === 0 ||
      !journeyDate ||
      totalAmount === undefined ||
      !seats.every((seat) => typeof seat === 'string' && seat.trim())
    ) {
      return res.status(400).json({
        success: false,
        message: 'Bus number, route origin, destination, time, seats, journey date, and total amount are required',
      });
    }

    const parsedDate = new Date(journeyDate);
    if (isNaN(parsedDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: 'Invalid journey date format',
      });
    }

    const normalizedBusNumber = busNumber.trim().toUpperCase();
    const bus = await Bus.findOne({ busNumber: normalizedBusNumber });
    if (!bus) {
      return res.status(400).json({ success: false, message: 'Bus not found' });
    }

    const normalizedSeats = seats.map((seat: string) => seat.trim().toUpperCase());
    const validSeats = getValidSeatNumbers(bus.seatCapacity, bus.layoutType);
    if (
      new Set(normalizedSeats).size !== normalizedSeats.length ||
      normalizedSeats.some((seat) => !validSeats.has(seat))
    ) {
      return res.status(400).json({ success: false, message: 'One or more seats are invalid' });
    }

    if (time.trim() !== bus.departureTime.trim()) {
      return res.status(400).json({ success: false, message: 'Invalid departure time' });
    }

    const route = await Route.findOne({ routeNumber: bus.routeNumber });
    const farePerSeat = getRouteFare(route, origin, destination);
    const submittedAmount = Number(totalAmount);
    const expectedAmount = farePerSeat === null ? null : farePerSeat * normalizedSeats.length;
    if (
      expectedAmount === null ||
      !Number.isFinite(submittedAmount) ||
      Math.round(submittedAmount * 100) !== Math.round(expectedAmount * 100)
    ) {
      return res.status(400).json({ success: false, message: 'Invalid booking fare' });
    }

    const booking = await Booking.create({
      bookingId: generateBookingId(),
      userId: req.user.uid,
      busNumber: normalizedBusNumber,
      origin: String(origin).trim(),
      destination: String(destination).trim(),
      time: String(time).trim(),
      seats: normalizedSeats,
      journeyDate: parsedDate,
      totalAmount: expectedAmount,
      status: 'pending',
    });

    return res.status(201).json({
      success: true,
      message: 'Booking created successfully',
      data: booking,
    });
  } catch (error: any) {
    console.error('Error creating booking:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to create booking',
      error: error.message,
    });
  }
};

export const getMyBookings = async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user?.uid) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const bookings = await Booking.find({ userId: req.user.uid })
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: bookings.length,
      data: bookings,
    });
  } catch (error: any) {
    console.error('Error fetching bookings:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch bookings',
      error: error.message,
    });
  }
};

export const getMyUpcomingBookings = async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user?.uid) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const todayStart = getUtcStartOfToday();
    const bookings = await getConfirmedBookingsForUser(req.user.uid, {
      $gte: todayStart,
    });

    return res.status(200).json({
      success: true,
      count: bookings.length,
      data: bookings,
    });
  } catch (error: any) {
    console.error('Error fetching upcoming bookings:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch upcoming bookings',
      error: error.message,
    });
  }
};

export const getMyPastBookings = async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user?.uid) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const todayStart = getUtcStartOfToday();
    const bookings = await getConfirmedBookingsForUser(req.user.uid, {
      $lt: todayStart,
    });

    return res.status(200).json({
      success: true,
      count: bookings.length,
      data: bookings,
    });
  } catch (error: any) {
    console.error('Error fetching past bookings:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch past bookings',
      error: error.message,
    });
  }
};

export const updateBookingStatus = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!status || !['pending', 'confirmed', 'cancelled'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid status',
      });
    }

    const booking = await Booking.findOneAndUpdate(
      { _id: id },
      { status },
      { new: true }
    );

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: 'Booking not found',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Booking status updated',
      data: booking,
    });
  } catch (error: any) {
    console.error('Error updating booking status:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update booking status',
      error: error.message,
    });
  }
};

export const getBookedSeatsByBusAndDate = async (req: AuthRequest, res: Response) => {
  try {
    const { busNumber, date } = req.query;

    if (!busNumber || !date) {
      return res.status(400).json({
        success: false,
        message: 'Bus number and date are required',
      });
    }

    const journeyDate = new Date(date as string);
    if (isNaN(journeyDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: 'Invalid date format',
      });
    }

    journeyDate.setUTCHours(0, 0, 0, 0);
    const nextDay = new Date(journeyDate);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);

    const bookings = await Booking.find({
      busNumber: String(busNumber).toUpperCase(),
      journeyDate: { $gte: journeyDate, $lt: nextDay },
      status: 'confirmed',
    }).select('seats');

    const bookedSeats = bookings.flatMap((booking) => booking.seats);

    return res.status(200).json({
      success: true,
      data: bookedSeats,
    });
  } catch (error: any) {
    console.error('Error fetching booked seats:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch booked seats',
      error: error.message,
    });
  }
};

export const getTripPassengerDetails = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const { date, busNumber, time } = req.query;

    if (
      !date ||
      typeof date !== 'string' ||
      !busNumber ||
      typeof busNumber !== 'string' ||
      !time ||
      typeof time !== 'string'
    ) {
      return res.status(400).json({
        success: false,
        message: 'Date, bus number and time are required',
      });
    }

    const dateRange = getUtcDateRange(date);

    const bookings = await Booking.find({
      busNumber: busNumber.trim().toUpperCase(),
      time: time.trim(),
      journeyDate: {
        $gte: dateRange!.start,
        $lt: dateRange!.end,
      },
      status: 'confirmed',
    });

    const passengerDetails = await Promise.all(
      bookings.map(async (booking) => {
        const user = await User.findOne({
          uid: booking.userId,
        }).select('email phone');

        const ticket = await Ticket.findOne({
          bookingId: booking.bookingId,
        }).select('ticketId');

        return {
          email: user?.email || 'N/A',
          phoneNumber: user?.phone || 'N/A',
          ticketId: ticket?.ticketId || 'N/A',
          bookedSeats: booking.seats,
          origin: booking.origin,
          destination: booking.destination,
        };
      })
    );

    return res.status(200).json({
      success: true,
      count: passengerDetails.length,
      data: passengerDetails,
    });
  } catch (error: any) {
    console.error(error);

    return res.status(500).json({
      success: false,
      message: 'Failed to fetch trip passenger details',
    });
  }
};