"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isEnum = void 0;
/** Narrow an untrusted value (e.g. a query string) to a Prisma enum member. */
const isEnum = (e, v) => typeof v === "string" && Object.values(e).includes(v);
exports.isEnum = isEnum;
