// Response shapes the suites assert against. Declared rather than inferred
// from a `json()` that defaults to `any`, so a test that reads a field the API
// stopped returning fails to compile instead of comparing undefined.
export type RoomResponse = {
  id: string;
  number: number;
  beds: number;
  createdAt: string;
  updatedAt: string;
};

export type RoomListResponse = {
  items: RoomResponse[];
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
