// Every row there is: these collections do not paginate. See spec 0017.
type List<T> = {
  items: T[];
};

// Declared, not inferred: json() defaults to `any`, so an untyped read of a
// dropped field silently compares undefined.
export type HotelResponse = {
  id: string;
  ownerId: string;
  // Present only under ?include=owner.
  owner?: AccountResponse;
  name: string;
  createdAt: string;
  updatedAt: string;
};

export type HotelListResponse = List<HotelResponse>;

export type SessionResponse = {
  id: string;
  email: string;
  name: string;
  role: string;
  // oxlint-disable-next-line typescript/no-restricted-types -- the column is nullable and the wire carries JSON null
  hotelId: string | null;
  csrfToken: string;
};

export type AccountResponse = {
  id: string;
  email: string;
  name: string;
  role: string;
  createdAt: string;
  updatedAt: string;
};

export type AccountListResponse = List<AccountResponse>;

export type ErrorObjectResponse = {
  id: string;
  status: string;
  code: string;
  title: string;
  detail: string;
  source?: { pointer?: string; parameter?: string; header?: string };
};

export type ErrorResponse = {
  errors: ErrorObjectResponse[];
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

export type OpenApiOperation = {
  tags?: string[];
  summary?: string;
  security?: Array<Record<string, string[]>>;
  responses: Record<string, OpenApiResponse>;
};

export type OpenApiDocument = {
  openapi: string;
  components: { schemas: Record<string, unknown>; securitySchemes: Record<string, unknown> };
  tags: Array<{ name: string }>;
  paths: Record<string, Record<string, OpenApiOperation>>;
};
