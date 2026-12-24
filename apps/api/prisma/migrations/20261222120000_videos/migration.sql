-- CreateEnum
CREATE TYPE "VideoStatus" AS ENUM ('UPLOADING', 'DRAFT', 'REVIEW', 'PUBLISHED', 'REJECTED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "Video" (
    "id" UUID NOT NULL,
    "status" "VideoStatus" NOT NULL DEFAULT 'UPLOADING',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "discipline" TEXT,
    "difficulty" "Difficulty" NOT NULL DEFAULT 'ALL',
    "equipment" TEXT,
    "teacherId" UUID,
    "uploadedById" UUID NOT NULL,
    "assetId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" BIGINT NOT NULL,
    "seconds" INTEGER,
    "rejection" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL,
    "publishedAt" TIMESTAMPTZ,

    CONSTRAINT "Video_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VideoPoster" (
    "videoId" UUID NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "VideoPoster_pkey" PRIMARY KEY ("videoId")
);

-- CreateTable
CREATE TABLE "VideoView" (
    "userId" UUID NOT NULL,
    "videoId" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "watchedAt" TIMESTAMPTZ,
    "completedAt" TIMESTAMPTZ,
    "favorite" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "VideoView_pkey" PRIMARY KEY ("userId","videoId")
);

-- CreateTable
CREATE TABLE "_ServiceToVideo" (
    "A" UUID NOT NULL,
    "B" UUID NOT NULL,

    CONSTRAINT "_ServiceToVideo_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE UNIQUE INDEX "Video_assetId_key" ON "Video"("assetId");

-- CreateIndex
CREATE INDEX "Video_status_publishedAt_idx" ON "Video"("status", "publishedAt");

-- CreateIndex
CREATE INDEX "Video_teacherId_idx" ON "Video"("teacherId");

-- CreateIndex
CREATE INDEX "Video_uploadedById_idx" ON "Video"("uploadedById");

-- CreateIndex
CREATE INDEX "VideoView_videoId_idx" ON "VideoView"("videoId");

-- CreateIndex
CREATE INDEX "_ServiceToVideo_B_index" ON "_ServiceToVideo"("B");

-- AddForeignKey
ALTER TABLE "Video" ADD CONSTRAINT "Video_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "Teacher"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Video" ADD CONSTRAINT "Video_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VideoPoster" ADD CONSTRAINT "VideoPoster_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VideoView" ADD CONSTRAINT "VideoView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VideoView" ADD CONSTRAINT "VideoView_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ServiceToVideo" ADD CONSTRAINT "_ServiceToVideo_A_fkey" FOREIGN KEY ("A") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ServiceToVideo" ADD CONSTRAINT "_ServiceToVideo_B_fkey" FOREIGN KEY ("B") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Supabase expone "public" por REST: sin RLS, las tablas nuevas quedarían abiertas.
ALTER TABLE "Video" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VideoPoster" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VideoView" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "_ServiceToVideo" ENABLE ROW LEVEL SECURITY;

INSERT INTO "RolePermission" ("role", "module", "level") VALUES ('ADMIN', 'VIDEOS', 'APPROVE'), ('SUPPORT', 'VIDEOS', 'EDIT');
