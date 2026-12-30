-- AlterTable: add hidden_from_recent flag to workouts
-- This field controls visibility in the "Recent workouts" list on the Training page.
-- Hidden workouts remain fully intact in history, statistics, and personal records.
ALTER TABLE "workouts" ADD COLUMN "hidden_from_recent" BOOLEAN NOT NULL DEFAULT false;
