import {roomApi} from "./room-api.mjs";

// The hub and its ld0.org alias share this database so either hostname can join a room.
export class TouchRisRooms {
  constructor(ctx) {
    const storage = ctx.storage;
    const sql = storage.sql;
    sql.exec(`
      CREATE TABLE IF NOT EXISTS rooms (
        code TEXT PRIMARY KEY, seed INTEGER NOT NULL, host_key TEXT NOT NULL, guest_key TEXT,
        touched INTEGER NOT NULL, host_seen INTEGER NOT NULL, guest_seen INTEGER NOT NULL DEFAULT 0,
        host_left INTEGER NOT NULL DEFAULT 0, guest_left INTEGER NOT NULL DEFAULT 0,
        host_seq INTEGER NOT NULL DEFAULT 0, guest_seq INTEGER NOT NULL DEFAULT 0,
        host_revision INTEGER NOT NULL DEFAULT 0, guest_revision INTEGER NOT NULL DEFAULT 0,
        host_snapshot TEXT, guest_snapshot TEXT
      );
      CREATE INDEX IF NOT EXISTS rooms_expiry ON rooms(touched);
      CREATE TABLE IF NOT EXISTS room_messages (
        code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
        seat INTEGER NOT NULL, id INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(code, seat, id)
      );
    `);
    // Expose the three database operations used by the original shared room protocol.
    this.db = {
      prepare(query) {
        return {bind(...args) {
          const run = () => sql.exec(query, ...args);
          return {run, first: () => run().toArray()[0], all: () => run().toArray()};
        }};
      },
      batch(statements) {
        return storage.transactionSync(() => statements.map(statement => ({results: statement.all()})));
      }
    };
  }

  fetch(request) {
    return roomApi(request, this.db);
  }
}
