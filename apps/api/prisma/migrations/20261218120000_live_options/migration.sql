-- Opciones de video por clase.
ALTER TABLE "Event" ADD COLUMN "studentCameras" BOOLEAN NOT NULL DEFAULT true,
                    ADD COLUMN "videoSaver" BOOLEAN NOT NULL DEFAULT false;
