CREATE TABLE restaurants(id text PRIMARY KEY, city text NOT NULL, is_open boolean NOT NULL, info jsonb NOT NULL);
--> statement-breakpoint
CREATE TABLE dishes(id text PRIMARY KEY, restaurant_id text NOT NULL REFERENCES restaurants, info jsonb NOT NULL);
--> statement-breakpoint
CREATE INDEX menu ON dishes(restaurant_id);
--> statement-breakpoint
CREATE TABLE users(id uuid PRIMARY KEY, email text UNIQUE, password_hash text, profile jsonb NOT NULL, revision int NOT NULL DEFAULT 1, temporary boolean NOT NULL, created timestamptz NOT NULL DEFAULT now());
--> statement-breakpoint
CREATE TABLE sessions(token_hash text PRIMARY KEY, owner uuid NOT NULL REFERENCES users ON DELETE CASCADE, expires timestamptz NOT NULL);
--> statement-breakpoint
CREATE TABLE carts(owner uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE, version int NOT NULL DEFAULT 0, lines jsonb NOT NULL DEFAULT '[]', limits jsonb NOT NULL DEFAULT '{}');
--> statement-breakpoint
CREATE TABLE confirmations(id text PRIMARY KEY, owner uuid NOT NULL REFERENCES users ON DELETE CASCADE, signature text NOT NULL, expires bigint NOT NULL, state text NOT NULL CHECK(state IN ('active','revoked','consumed')), challenge text);
--> statement-breakpoint
CREATE UNIQUE INDEX one_preview ON confirmations(owner) WHERE state='active';
--> statement-breakpoint
CREATE TABLE orders(id uuid PRIMARY KEY, owner uuid NOT NULL REFERENCES users ON DELETE CASCADE, preview text UNIQUE NOT NULL REFERENCES confirmations, receipt jsonb NOT NULL, destination jsonb NOT NULL, placed bigint NOT NULL, status text NOT NULL CHECK(status in ('PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')));
--> statement-breakpoint
CREATE INDEX customer_history ON orders(owner, placed DESC);
--> statement-breakpoint
CREATE TABLE order_events(seq bigserial PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders ON DELETE CASCADE, status text NOT NULL, at_ms bigint NOT NULL, UNIQUE(order_id,status));
--> statement-breakpoint
CREATE TABLE replies(owner uuid REFERENCES users ON DELETE CASCADE, request_key text NOT NULL, fingerprint text NOT NULL, result jsonb NOT NULL, PRIMARY KEY(owner,request_key));
--> statement-breakpoint
CREATE TABLE conversations(owner uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE, state jsonb NOT NULL DEFAULT '{}', busy_until bigint NOT NULL DEFAULT 0, lease text);
--> statement-breakpoint
CREATE TABLE turns(owner uuid REFERENCES users ON DELETE CASCADE, id uuid NOT NULL, reply jsonb NOT NULL, PRIMARY KEY(owner,id));
