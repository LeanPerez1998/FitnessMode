-- Clases en vivo: cuándo la terminó el profesor y a quién sacó de la sala.
ALTER TABLE "Event" ADD COLUMN "liveEndedAt" TIMESTAMPTZ;
ALTER TABLE "Booking" ADD COLUMN "expelledAt" TIMESTAMPTZ;
