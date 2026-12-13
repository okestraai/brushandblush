-- admin-pipeline-engineer (M6/M7): review decisions (MOD-1/3/6, SEED-7), generation audit (MOD-5, ADM-2),
-- seeding runs (SEED-1/4/5) and order notes (ADM-7). Additive only.
-- CreateEnum
CREATE TYPE "DesignReviewDecision" AS ENUM ('approve', 'reject', 'send_back');

-- CreateEnum
CREATE TYPE "DesignReviewStage" AS ENUM ('first', 'second');

-- CreateEnum
CREATE TYPE "SeedRunStatus" AS ENUM ('running', 'completed', 'stopped', 'failed');


-- CreateTable
CREATE TABLE "design_reviews" (
    "id" TEXT NOT NULL,
    "design_id" TEXT NOT NULL,
    "reviewer_id" TEXT,
    "decision" "DesignReviewDecision" NOT NULL,
    "stage" "DesignReviewStage",
    "bulk" BOOLEAN NOT NULL DEFAULT false,
    "rating_confirmed" "DesignRating" NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "design_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "design_generations" (
    "id" TEXT NOT NULL,
    "design_id" TEXT NOT NULL,
    "run_id" TEXT,
    "row_key" TEXT NOT NULL,
    "scene" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "template_version" INTEGER NOT NULL,
    "prompt" TEXT NOT NULL,
    "negative_prompt" TEXT NOT NULL DEFAULT '',
    "generator" TEXT NOT NULL,
    "model_version" TEXT NOT NULL,
    "seed" INTEGER,
    "llm_model" TEXT,
    "llm_output" JSONB,
    "checks" JSONB,
    "checks_passed" BOOLEAN NOT NULL DEFAULT false,
    "perceptual_hash" TEXT,
    "proposed_rating" "DesignRating" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "design_generations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seed_runs" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "status" "SeedRunStatus" NOT NULL DEFAULT 'running',
    "options" JSONB NOT NULL DEFAULT '{}',
    "report" JSONB,
    "coverage" JSONB,
    "cost_cents" INTEGER NOT NULL DEFAULT 0,
    "cost_cap_cents" INTEGER NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seed_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_notes" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "author_id" TEXT,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "design_reviews_design_id_created_at_idx" ON "design_reviews"("design_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "design_generations_design_id_key" ON "design_generations"("design_id");

-- CreateIndex
CREATE INDEX "design_generations_run_id_idx" ON "design_generations"("run_id");

-- CreateIndex
CREATE INDEX "order_notes_order_id_idx" ON "order_notes"("order_id");

-- AddForeignKey
ALTER TABLE "design_reviews" ADD CONSTRAINT "design_reviews_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_reviews" ADD CONSTRAINT "design_reviews_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_generations" ADD CONSTRAINT "design_generations_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_generations" ADD CONSTRAINT "design_generations_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "seed_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_notes" ADD CONSTRAINT "order_notes_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_notes" ADD CONSTRAINT "order_notes_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- An approval always says which approval it is (MOD-6); reject / send back never carry a stage.
ALTER TABLE "design_reviews" ADD CONSTRAINT "design_reviews_stage_shape" CHECK (("decision" = 'approve') = ("stage" IS NOT NULL));
-- G-15: a bulk approval can only ever be a first approval.
ALTER TABLE "design_reviews" ADD CONSTRAINT "design_reviews_bulk_first_only" CHECK (NOT "bulk" OR "stage" = 'first' OR "decision" <> 'approve');
