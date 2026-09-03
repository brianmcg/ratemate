import { type Static, type TSchema, Type } from 'typebox';

// A collection, whole. There is no cursor and no count: `items` is every row
// there is, so a consumer never has to ask whether it is looking at all of
// them — which is what a picker and a name lookup need and a page cannot give.
// An object rather than a bare array, so a field can be added later without
// breaking a client.
export const listResponseSchema = <T extends TSchema>(item: T) =>
  Type.Object(
    { items: Type.Array(item) },
    { description: 'Every row in the collection, oldest first.' },
  );

// Derives in full from the factory, so renaming `items` moves the type with it.
export type List<T extends TSchema> = Static<ReturnType<typeof listResponseSchema<T>>>;

// The same envelope over a plain type, for a shape narrowed after the wire and
// so having no schema of its own. Derives from `List`, so it cannot name a
// different field.
export type ListOf<T> = { [K in keyof List<TSchema>]: T[] };
