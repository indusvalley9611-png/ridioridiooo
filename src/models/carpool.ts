/**
 * NEXORA RIDE — BlaBlaCar Carpool Data Models (10/10 Enhanced)
 */

export type ChattinessLevel = 'Bla' | 'BlaBla' | 'BlaBlaBla';

export interface DriverRatingBreakdown {
  punctuality: number; // e.g. 5.0
  drivingSafety: number; // e.g. 4.9
  cleanliness: number; // e.g. 5.0
  friendliness: number; // e.g. 4.9
}

export interface PassengerReview {
  id: string;
  authorName: string;
  authorAvatar?: string;
  authorLocation: string;
  rating: number;
  date: string;
  comment: string;
  verifiedTrip: boolean;
}

export interface CarpoolDriver {
  id: string;
  name: string;
  avatarUrl?: string;
  rating: number | null; // null if no reviews yet
  reviewCount: number;
  experienceLevel?: 'Newbie' | 'Intermediate' | 'Experienced' | 'Ambassador';
  chattiness?: ChattinessLevel;
  isIdVerified: boolean;
  isPhoneVerified: boolean;
  isEmailVerified: boolean;
  isBackgroundChecked: boolean;
  memberSince: string;
  miniBio?: string;
  ratingBreakdown?: DriverRatingBreakdown;
  recentReviews?: PassengerReview[];
  tripsCompleted: number;
}

export interface CarDetails {
  make: string;
  model: string;
  color: string;
  year?: number;
  licensePlate?: string;
  fuelType?: 'Electric' | 'Petrol' | 'Diesel' | 'Hybrid';
  bootSpaceLiters?: number;
}

export interface RideAmenities {
  ac: boolean;
  maxTwoInBack: boolean;
  luggageSize: 'small' | 'medium' | 'large';
  smokingAllowed: boolean;
  petsAllowed: boolean;
  ladiesOnly?: boolean;
  chargingPorts?: boolean;
  musicAllowed?: boolean;
}

export interface StopoverPoint {
  city: string;
  spot: string;
  eta: string;
  isStopForRefreshment?: boolean;
  refreshmentDurationMinutes?: number;
}

export interface PassengerBooking {
  id: string;
  passengerId: string;
  passengerName: string;
  passengerPhone: string;
  seatsBooked: number;
  boardingPin: string; // 4-digit secure boarding verification PIN
  bookedAt: string;
  paymentType?: 'full' | 'advance_10_percent' | 'full_charge_10_percent';
  bookingPriority?: 1 | 2; // 1 = Provisional (10% advance), 2 = Guaranteed Full (100%)
  status?: 'confirmed' | 'provisional' | 'bumped' | 'cancelled';
  advanceAmount?: number;
  remainingAmount?: number;
}

export interface PriceBreakdown {
  fuelShare: number;
  tollShare: number;
  platformSafetyFee: number;
  totalPerSeat: number;
  co2SavedKg: number;
  platformCommission?: number; // France: 10%
  driverPayout?: number; // France: 90%
}

export interface CarpoolRide {
  id: string;
  driver: CarpoolDriver;
  origin: {
    city: string;
    spot: string;
    address: string;
    latitude?: number;
    longitude?: number;
  };
  destination: {
    city: string;
    spot: string;
    address: string;
    latitude?: number;
    longitude?: number;
  };
  stopovers: StopoverPoint[];
  date: string; // YYYY-MM-DD
  departureTime: string; // e.g. "06:30 AM"
  arrivalTime: string; // e.g. "11:00 AM"
  duration: string; // e.g. "4h 30m"
  distanceKm: number;
  totalSeats: number;
  availableSeats: number;
  pricePerSeat: number; // in INR or EUR
  currency: 'INR' | 'EUR';
  country?: 'IN' | 'FR';
  priceBreakdown: PriceBreakdown;
  car: CarDetails;
  amenities: RideAmenities;
  isInstantBooking: boolean;
  passengers: PassengerBooking[];
  notes?: string;
  status: 'active' | 'in_progress' | 'completed' | 'cancelled';
  createdAt: string;
}

export interface CarpoolTicket {
  bookingId: string;
  bookingCode: string; // e.g. "NX-73821"
  boardingPin: string; // 4-digit PIN e.g. "4821"
  rideId: string;
  passengerId: string;
  passengerName: string;
  passengerPhone: string;
  seatsBooked: number;
  totalAmount: number;
  currency: 'INR' | 'EUR';
  country?: 'IN' | 'FR';
  status: 'pending_payment' | 'confirmed' | 'provisional' | 'bumped' | 'boarded' | 'completed' | 'cancelled';
  paymentType?: 'full' | 'advance_10_percent' | 'full_charge_10_percent';
  paymentStatus?: 'unpaid' | 'paid' | 'refunded' | 'non_refundable' | 'free_community';
  bookingPriority?: 1 | 2; // Legacy fallback
  advanceAmountPaid?: number; // Legacy 10% advance amount for historical tickets
  remainingAmountDue?: number; // Legacy remaining balance for historical tickets
  platformCommission?: number; // 10%
  driverPayout?: number; // 90%
  stripePaymentIntentId?: string;
  stripeClientSecret?: string;
  stripeCheckoutUrl?: string;
  expiresAt?: string;
  creditExpiryDate?: string;
  bookedAt: string;
  qrCodeUrl: string;
  ride: CarpoolRide;
}

export interface FranceBookingCredit {
  id: string;
  userId: string;
  amountEur: number;
  originalBookingId: string;
  originalJourneyDate: string; // ISO date YYYY-MM-DD
  expiresAt: string; // ISO timestamp (journey date + 24 hours)
  isUsed: boolean;
  usedInBookingId?: string;
  createdAt: string;
  reason: 'bumped_by_full_payment' | 'passenger_cancelled' | 'driver_schedule_change';
}

export interface ChatMessage {
  id: string;
  sender: 'passenger' | 'driver';
  text: string;
  timestamp: string;
  status: 'sent' | 'delivered' | 'read';
}

export interface PublishRideInput {
  originCity: string;
  originSpot: string;
  destinationCity: string;
  destinationSpot: string;
  stopovers?: StopoverPoint[];
  date: string;
  departureTime: string;
  seatsAvailable: number;
  pricePerSeat: number;
  distanceKm?: number;
  durationMin?: number;
  country?: 'IN' | 'FR';
  currency?: 'INR' | 'EUR';
  carMake: string;
  carModel: string;
  carColor: string;
  ac: boolean;
  maxTwoInBack: boolean;
  luggageSize: 'small' | 'medium' | 'large';
  smokingAllowed: boolean;
  petsAllowed: boolean;
  instantBooking: boolean;
  notes?: string;
}
