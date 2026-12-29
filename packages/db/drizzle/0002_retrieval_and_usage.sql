-- pgvector. Not a trusted extension: a superuser (or the host) has to allow it.
CREATE EXTENSION IF NOT EXISTS vector;
--> statement-breakpoint
CREATE TABLE "ai_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"feature" varchar(32) NOT NULL,
	"model" varchar(100) NOT NULL,
	"user_id" uuid,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"outcome" varchar(32) NOT NULL,
	"cached" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "answer_cache" (
	"bundle_hash" varchar(64) NOT NULL,
	"question_hash" varchar(64) NOT NULL,
	"embedding" vector(1024),
	"response" jsonb NOT NULL,
	"hits" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "answer_cache_bundle_hash_question_hash_pk" PRIMARY KEY("bundle_hash","question_hash")
);
--> statement-breakpoint
CREATE TABLE "kb_chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" varchar(16) NOT NULL,
	"source_id" varchar(200) NOT NULL,
	"chunk_index" integer DEFAULT 0 NOT NULL,
	"ticket_id" uuid,
	"title" varchar(200) NOT NULL,
	"keywords" text DEFAULT '' NOT NULL,
	"content" text NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	"embedding" vector(1024),
	"embedding_model" varchar(100),
	"search_text" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', "kb_chunks"."title"), 'A') || setweight(to_tsvector('english', "kb_chunks"."keywords"), 'B') || setweight(to_tsvector('english', "kb_chunks"."content"), 'C')) STORED,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kb_gaps" (
	"question_hash" varchar(64) PRIMARY KEY NOT NULL,
	"question" varchar(300) NOT NULL,
	"times_asked" integer DEFAULT 1 NOT NULL,
	"last_asked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ticket_summaries" (
	"ticket_id" uuid PRIMARY KEY NOT NULL,
	"summary" text NOT NULL,
	"summarized_through" timestamp(6) with time zone,
	"message_count" integer DEFAULT 0 NOT NULL,
	"model" varchar(100) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ticket_ai_analyses" ADD COLUMN "sentiment" varchar(16);--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_chunks" ADD CONSTRAINT "kb_chunks_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_summaries" ADD CONSTRAINT "ticket_summaries_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_created_idx" ON "ai_usage" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "ai_usage_user_created_idx" ON "ai_usage" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "answer_cache_embedding_idx" ON "answer_cache" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "kb_chunks_source_idx" ON "kb_chunks" USING btree ("source","source_id","chunk_index");--> statement-breakpoint
CREATE INDEX "kb_chunks_search_idx" ON "kb_chunks" USING gin ("search_text");--> statement-breakpoint
CREATE INDEX "kb_chunks_embedding_idx" ON "kb_chunks" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "kb_gaps_asked_idx" ON "kb_gaps" USING btree ("times_asked");