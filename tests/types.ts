// Every list endpoint answers with this. `total` is present only when the
// caller asked for it with ?includeTotal=true.
type Page<T> = {
  items: T[];
  // eslint-disable-next-line @typescript-eslint/no-restricted-types -- the wire carries JSON null on the last page
  nextCursor: string | null;
  hasMore: boolean;
  total?: number;
};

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

export type RoomListResponse = Page<RoomResponse>;

export type HotelResponse = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
};

export type HotelListResponse = Page<HotelResponse>;

export type UserResponse = {
  id: string;
  email: string;
  role: string;
  // eslint-disable-next-line @typescript-eslint/no-restricted-types -- the column is nullable and the wire carries JSON null
  hotelId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type SessionResponse = {
  id: string;
  email: string;
  role: string;
  // eslint-disable-next-line @typescript-eslint/no-restricted-types -- the column is nullable and the wire carries JSON null
  hotelId: string | null;
  csrfToken: string;
};

export type AdminUserResponse = {
  id: string;
  email: string;
  role: string;
  // eslint-disable-next-line @typescript-eslint/no-restricted-types -- the column is nullable and the wire carries JSON null
  hotelId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminUserListResponse = Page<AdminUserResponse>;

export type ErrorResponse = {
  statusCode: number;
  code: string;
  error: string;
  message: string;
  requestId: string;
};

export type ReadyResponse = {
  status: string;
  postgres: string;
  redis: string;
};

// The document a generator produces, narrowed to what the suite asserts on.
export type OpenApiResponse = {
  description: string;
  content?: {
    'application/json': { schema: { $ref?: string; properties?: Record<string, unknown> } };
  };
};

export type OpenApiDocument = {
  openapi: string;
  components: { schemas: Record<string, unknown>; securitySchemes: Record<string, unknown> };
  tags: Array<{ name: string }>;
  paths: Record<
    string,
    Record<
      string,
      {
        tags?: string[];
        summary?: string;
        security?: Array<Record<string, string[]>>;
        responses: Record<string, OpenApiResponse>;
      }
    >
  >;
};
