import { ACCOUNT_TYPE, HOTEL_TYPE } from 'schemas';
import type {
  Account,
  AccountCollectionDocument,
  AccountDocument,
  AccountResource,
  Hotel,
  HotelBody,
  HotelCollectionDocument,
  HotelCreateDocument,
  HotelDocument,
  HotelResource,
  HotelUpdateDocument,
  HotelWithOwner,
  UserCreateBody,
  UserCreateDocument,
  UserUpdateBody,
  UserUpdateDocument,
} from 'schemas';

// The boundary between the wire and the app. Components hold flat objects, so
// nothing above this file reads `data.attributes.name` or resolves an `included`
// entry by identity — which is the job every JSON:API client exists to do.

const toAccount = (resource: AccountResource): Account => ({
  id: resource.id,
  ...resource.attributes,
});

// `included` is a flat array shared by every resource in the document, so an
// owner is found by the identity its hotel points at rather than by position.
const toHotel = (resource: HotelResource, owners: Map<string, Account>): Hotel => {
  const owner = owners.get(resource.relationships.owner.data.id);

  return {
    id: resource.id,
    ownerId: resource.relationships.owner.data.id,
    ...resource.attributes,
    ...(owner && { owner }),
  };
};

const ownersIn = (included: AccountResource[] | undefined): Map<string, Account> =>
  new Map((included ?? []).map((resource) => [resource.id, toAccount(resource)]));

export const accountFrom = (document: AccountDocument): Account => toAccount(document.data);

export const accountsFrom = (document: AccountCollectionDocument): Account[] =>
  document.data.map((resource) => toAccount(resource));

export const hotelFrom = (document: HotelDocument): Hotel =>
  toHotel(document.data, ownersIn(document.included));

export const hotelsFrom = (document: HotelCollectionDocument): Hotel[] => {
  const owners = ownersIn(document.included);

  return document.data.map((resource) => toHotel(resource, owners));
};

// A caller that sent `?include=owner` has ruled out an absent owner, so it names
// the narrower type. Checked rather than asserted: a response that ignored the
// include fails here, where the reason is legible, instead of rendering a table
// of undefined names.
export const hotelsWithOwnerFrom = (document: HotelCollectionDocument): HotelWithOwner[] =>
  hotelsFrom(document).map((hotel) => {
    if (!hotel.owner) {
      throw new Error(`hotel ${hotel.id} arrived without the owner the request included`);
    }

    return { ...hotel, owner: hotel.owner };
  });

// The other direction. A write sends a document too, so the forms keep building
// the flat bodies they always have and this is the one place they become one.

export const hotelCreateDocument = (body: HotelBody): HotelCreateDocument => ({
  data: {
    type: HOTEL_TYPE,
    attributes: { name: body.name },
    ...(body.ownerId && {
      relationships: { owner: { data: { type: ACCOUNT_TYPE, id: body.ownerId } } },
    }),
  },
});

// `id` is required on an update: the specification has a PATCH document name the
// resource it addresses, and the server answers 409 if it names another.
export const hotelUpdateDocument = (id: string, body: HotelBody): HotelUpdateDocument => ({
  data: { ...hotelCreateDocument(body).data, id },
});

export const userCreateDocument = (body: UserCreateBody): UserCreateDocument => ({
  data: { type: ACCOUNT_TYPE, attributes: body },
});

export const userUpdateDocument = (id: string, body: UserUpdateBody): UserUpdateDocument => ({
  data: { type: ACCOUNT_TYPE, id, attributes: body },
});

// One page of a collection: its rows, and the link to the page after it. `next`
// is `null` at the end, which is what stops an infinite query asking for more.
export type Page<T> = { rows: T[]; next: string | null };

export const accountPageFrom = (document: AccountCollectionDocument): Page<Account> => ({
  rows: accountsFrom(document),
  next: document.links.next,
});

export const hotelPageFrom = (document: HotelCollectionDocument): Page<HotelWithOwner> => ({
  rows: hotelsWithOwnerFrom(document),
  next: document.links.next,
});
