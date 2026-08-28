// Declared, not inferred: json() defaults to `any`, so an untyped read of a
// dropped field silently compares undefined.
export type RoomResponse = {
  id: string;
  hotelId: string;
  number: number;
  beds: number;
  createdAt: string;
  updatedAt: string;
};

export type RoomListResponse = {
  items: RoomResponse[];
  total: number;
};

export type HotelResponse = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
};

export type HotelListResponse = {
  items: HotelResponse[];
  total: number;
};

export type ErrorResponse = {
  statusCode: number;
  error: string;
  message: string;
  requestId: string;
};

export type ReadyResponse = {
  status: string;
  postgres: string;
  redis: string;
};
