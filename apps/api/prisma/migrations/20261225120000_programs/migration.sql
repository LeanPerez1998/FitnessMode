-- CreateTable
CREATE TABLE "Program" (
    "id" UUID NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "difficulty" "Difficulty" NOT NULL DEFAULT 'ALL',
    "weeks" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "Program_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProgramVideo" (
    "programId" UUID NOT NULL,
    "videoId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "week" INTEGER,

    CONSTRAINT "ProgramVideo_pkey" PRIMARY KEY ("programId","videoId")
);

-- CreateIndex
CREATE INDEX "ProgramVideo_videoId_idx" ON "ProgramVideo"("videoId");

-- AddForeignKey
ALTER TABLE "ProgramVideo" ADD CONSTRAINT "ProgramVideo_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgramVideo" ADD CONSTRAINT "ProgramVideo_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Supabase expone "public" por REST: sin RLS, las tablas nuevas quedarían abiertas.
ALTER TABLE "Program" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProgramVideo" ENABLE ROW LEVEL SECURITY;
