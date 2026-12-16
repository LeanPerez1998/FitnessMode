-- CreateEnum
CREATE TYPE "EventKind" AS ENUM ('CLASS', 'ONE_ON_ONE', 'CALL');

-- CreateEnum
CREATE TYPE "EventStatus" AS ENUM ('REQUESTED', 'SCHEDULED', 'CANCELED');

-- CreateEnum
CREATE TYPE "Difficulty" AS ENUM ('ALL', 'BEGINNER', 'INTERMEDIATE', 'ADVANCED');

-- CreateEnum
CREATE TYPE "Outcome" AS ENUM ('DONE', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('BOOKED', 'WAITING', 'CANCELED');

-- AlterTable
ALTER TABLE "CreditMove" ADD COLUMN     "bookingId" UUID;

-- CreateTable
CREATE TABLE "ContractItem" (
    "companyId" UUID NOT NULL,
    "serviceId" UUID NOT NULL,
    "quantity" INTEGER,

    CONSTRAINT "ContractItem_pkey" PRIMARY KEY ("companyId","serviceId")
);

-- CreateTable
CREATE TABLE "Setting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "cancelHours" INTEGER NOT NULL DEFAULT 4,
    "autoConfirmRequests" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Teacher" (
    "userId" UUID NOT NULL,
    "bio" TEXT,
    "disciplines" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Teacher_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "TeacherService" (
    "teacherId" UUID NOT NULL,
    "serviceId" UUID NOT NULL,

    CONSTRAINT "TeacherService_pkey" PRIMARY KEY ("teacherId","serviceId")
);

-- CreateTable
CREATE TABLE "Availability" (
    "id" UUID NOT NULL,
    "teacherId" UUID NOT NULL,
    "weekday" INTEGER NOT NULL,
    "from" TEXT NOT NULL,
    "to" TEXT NOT NULL,

    CONSTRAINT "Availability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimeOff" (
    "id" UUID NOT NULL,
    "teacherId" UUID NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "note" TEXT,

    CONSTRAINT "TimeOff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Event" (
    "id" UUID NOT NULL,
    "kind" "EventKind" NOT NULL,
    "status" "EventStatus" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "discipline" TEXT,
    "difficulty" "Difficulty" NOT NULL DEFAULT 'ALL',
    "equipment" TEXT,
    "serviceId" UUID,
    "hostId" UUID NOT NULL,
    "startsAt" TIMESTAMPTZ NOT NULL,
    "endsAt" TIMESTAMPTZ NOT NULL,
    "capacity" INTEGER NOT NULL,
    "seriesId" UUID,
    "companyId" UUID,
    "contactId" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL,
    "movedAt" TIMESTAMPTZ,
    "replacementReason" TEXT,
    "offers" UUID[],
    "outcome" "Outcome",
    "canceledReason" TEXT,

    CONSTRAINT "Event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Booking" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "BookingStatus" NOT NULL,
    "day" DATE NOT NULL,
    "planItemId" UUID,
    "assignmentId" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL,
    "canceledAt" TIMESTAMPTZ,
    "refunded" BOOLEAN NOT NULL DEFAULT false,
    "attended" BOOLEAN,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContractItem_serviceId_idx" ON "ContractItem"("serviceId");

-- CreateIndex
CREATE INDEX "TeacherService_serviceId_idx" ON "TeacherService"("serviceId");

-- CreateIndex
CREATE INDEX "Availability_teacherId_idx" ON "Availability"("teacherId");

-- CreateIndex
CREATE INDEX "TimeOff_teacherId_idx" ON "TimeOff"("teacherId");

-- CreateIndex
CREATE INDEX "Event_startsAt_idx" ON "Event"("startsAt");

-- CreateIndex
CREATE INDEX "Event_hostId_startsAt_idx" ON "Event"("hostId", "startsAt");

-- CreateIndex
CREATE INDEX "Event_seriesId_idx" ON "Event"("seriesId");

-- CreateIndex
CREATE INDEX "Event_serviceId_idx" ON "Event"("serviceId");

-- CreateIndex
CREATE INDEX "Event_companyId_idx" ON "Event"("companyId");

-- CreateIndex
CREATE INDEX "Event_contactId_idx" ON "Event"("contactId");

-- CreateIndex
CREATE INDEX "Booking_eventId_status_idx" ON "Booking"("eventId", "status");

-- CreateIndex
CREATE INDEX "Booking_userId_status_idx" ON "Booking"("userId", "status");

-- CreateIndex
CREATE INDEX "Booking_planItemId_idx" ON "Booking"("planItemId");

-- CreateIndex
CREATE INDEX "Booking_assignmentId_idx" ON "Booking"("assignmentId");

-- CreateIndex
CREATE INDEX "CreditMove_bookingId_idx" ON "CreditMove"("bookingId");

-- AddForeignKey
ALTER TABLE "ContractItem" ADD CONSTRAINT "ContractItem_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Contract"("companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractItem" ADD CONSTRAINT "ContractItem_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditMove" ADD CONSTRAINT "CreditMove_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Teacher" ADD CONSTRAINT "Teacher_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherService" ADD CONSTRAINT "TeacherService_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "Teacher"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherService" ADD CONSTRAINT "TeacherService_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Availability" ADD CONSTRAINT "Availability_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "Teacher"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeOff" ADD CONSTRAINT "TimeOff_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "Teacher"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_planItemId_fkey" FOREIGN KEY ("planItemId") REFERENCES "PlanItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "Assignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Reglas que Prisma no expresa
ALTER TABLE "Event" ADD CONSTRAINT "Event_dates" CHECK ("endsAt" > "startsAt");
ALTER TABLE "Event" ADD CONSTRAINT "Event_capacity" CHECK ("capacity" >= 1);
ALTER TABLE "Event" ADD CONSTRAINT "Event_service" CHECK (("kind" = 'CALL') = ("serviceId" IS NULL));
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_one_cover" CHECK (num_nonnulls("planItemId", "assignmentId") <= 1);
ALTER TABLE "Setting" ADD CONSTRAINT "Setting_single" CHECK ("id" = 1);
ALTER TABLE "Availability" ADD CONSTRAINT "Availability_range" CHECK ("weekday" BETWEEN 1 AND 7 AND "from" < "to");
ALTER TABLE "TimeOff" ADD CONSTRAINT "TimeOff_dates" CHECK ("endsOn" >= "startsOn");
CREATE UNIQUE INDEX "Booking_one_active" ON "Booking" ("eventId", "userId") WHERE "status" <> 'CANCELED';

-- Supabase expone "public" por REST: sin RLS, las tablas nuevas quedarían abiertas.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = current_schema() LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;

INSERT INTO "Setting" DEFAULT VALUES;
INSERT INTO "RolePermission" ("role", "module", "level") VALUES ('ADMIN', 'AGENDA', 'APPROVE'), ('SUPPORT', 'AGENDA', 'EDIT');
