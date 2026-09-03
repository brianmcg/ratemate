// Declared, not inferred: json() defaults to `any`, so an untyped read of a
// dropped field silently compares undefined.
export type HotelResource = {
  type: 'hotels';
  id: string;
  attributes: {
    name: string;
    createdAt: string;
    updatedAt: string;
  };
  relationships: {
    owner: { data: { type: 'users'; id: string }; links: { related: string } };
  };
  links: { self: string };
};

// `included` is present only under ?include=owner, and holds each distinct
// owner exactly once.
export type HotelResponse = {
  data: HotelResource;
  included?: AccountResource[];
};

// A collection carries its own links; `next` is null on the last page.
export type CollectionLinks = {
  self: string;
  next: string | null;
};

export type HotelListResponse = {
  data: HotelResource[];
  included?: AccountResource[];
  links: CollectionLinks;
};

export type SessionResponse = {
  id: string;
  email: string;
  name: string;
  role: string;
  // oxlint-disable-next-line typescript/no-restricted-types -- the column is nullable and the wire carries JSON null
  hotelId: string | null;
  csrfToken: string;
};

export type AccountResource = {
  type: 'users';
  id: string;
  attributes: {
    email: string;
    name: string;
    role: string;
    createdAt: string;
    updatedAt: string;
  };
  links: { self: string };
};

export type AccountResponse = {
  data: AccountResource;
};

export type AccountListResponse = {
  data: AccountResource[];
  links: CollectionLinks;
};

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
