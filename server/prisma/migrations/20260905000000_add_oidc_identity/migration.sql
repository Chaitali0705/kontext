ALTER TABLE "User" ADD COLUMN "authIssuer" TEXT;
ALTER TABLE "User" ADD COLUMN "authSubject" TEXT;

CREATE UNIQUE INDEX "User_authIssuer_authSubject_key"
ON "User"("authIssuer", "authSubject");