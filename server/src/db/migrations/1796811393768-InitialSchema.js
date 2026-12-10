/**
 * @typedef {import('typeorm').MigrationInterface} MigrationInterface
 * @typedef {import('typeorm').QueryRunner} QueryRunner
 */

/**
 * @class
 * @implements {MigrationInterface}
 */
export class InitialSchema1796811393768 {
    name = 'InitialSchema1796811393768'

    /**
     * @param {QueryRunner} queryRunner
     */
    async up(queryRunner) {
        await queryRunner.query(`
            CREATE TABLE "orders" (
                "id" int NOT NULL IDENTITY(1, 1),
                "orderNo" nvarchar(50) NOT NULL,
                "createdAt" datetime2 NOT NULL CONSTRAINT "DF_1f4b9818a08b822a31493fdee99" DEFAULT getdate(),
                CONSTRAINT "UQ_9e116d4adfd60229dc662a81b03" UNIQUE ("orderNo"),
                CONSTRAINT "PK_710e2d4957aa5878dfe94e4ac2f" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "panels" (
                "id" int NOT NULL IDENTITY(1, 1),
                "orderId" int NOT NULL,
                "panelNo" nvarchar(50) NOT NULL,
                "createdAt" datetime2 NOT NULL CONSTRAINT "DF_5f7d4fd8540272b91f5b7495103" DEFAULT getdate(),
                CONSTRAINT "UQ_panels_order_panelNo" UNIQUE ("orderId", "panelNo"),
                CONSTRAINT "PK_28351db7a5287474802f65f837b" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE TABLE "images" (
                "id" uniqueidentifier NOT NULL,
                "orderId" int,
                "panelId" int,
                "deviceType" nvarchar(40) NOT NULL,
                "status" nvarchar(20) NOT NULL,
                "fileName" nvarchar(100) NOT NULL,
                "mimeType" nvarchar(50) NOT NULL,
                "fileSize" int NOT NULL,
                "fileWidth" int NOT NULL,
                "fileHeight" int NOT NULL,
                "originalName" nvarchar(255) NOT NULL,
                "originalMimeType" nvarchar(50) NOT NULL,
                "originalSize" int NOT NULL,
                "width" int NOT NULL,
                "height" int NOT NULL,
                "brightness" float NOT NULL,
                "sharpness" float NOT NULL,
                "createdAt" datetime2 NOT NULL CONSTRAINT "DF_7d6aeb71e71eb3f75a84db35db2" DEFAULT getdate(),
                CONSTRAINT "PK_1fe148074c6a1a91b63cb9ee3c9" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IX_images_deviceType" ON "images" ("deviceType")
        `);
        await queryRunner.query(`
            CREATE INDEX "IX_images_panelId" ON "images" ("panelId")
        `);
        await queryRunner.query(`
            CREATE TABLE "image_fields" (
                "id" int NOT NULL IDENTITY(1, 1),
                "imageId" uniqueidentifier NOT NULL,
                "key" nvarchar(50) NOT NULL,
                "value" nvarchar(500),
                "confidence" float,
                CONSTRAINT "UQ_image_fields_image_key" UNIQUE ("imageId", "key"),
                CONSTRAINT "PK_88bfc4d6e204a860144912d2fbf" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IX_image_fields_key_value" ON "image_fields" ("key", "value")
        `);
        await queryRunner.query(`
            ALTER TABLE "panels"
            ADD CONSTRAINT "FK_4e8a8e292c24139a6da4c26738b" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "images"
            ADD CONSTRAINT "FK_a190a543588bba6d65d0b53b9ec" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "images"
            ADD CONSTRAINT "FK_709f2cf8a1636da8a1028c1c640" FOREIGN KEY ("panelId") REFERENCES "panels"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields"
            ADD CONSTRAINT "FK_07d20552febadd3073e14f5cd4b" FOREIGN KEY ("imageId") REFERENCES "images"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    }

    /**
     * @param {QueryRunner} queryRunner
     */
    async down(queryRunner) {
        await queryRunner.query(`
            ALTER TABLE "image_fields" DROP CONSTRAINT "FK_07d20552febadd3073e14f5cd4b"
        `);
        await queryRunner.query(`
            ALTER TABLE "images" DROP CONSTRAINT "FK_709f2cf8a1636da8a1028c1c640"
        `);
        await queryRunner.query(`
            ALTER TABLE "images" DROP CONSTRAINT "FK_a190a543588bba6d65d0b53b9ec"
        `);
        await queryRunner.query(`
            ALTER TABLE "panels" DROP CONSTRAINT "FK_4e8a8e292c24139a6da4c26738b"
        `);
        await queryRunner.query(`
            DROP INDEX "IX_image_fields_key_value" ON "image_fields"
        `);
        await queryRunner.query(`
            DROP TABLE "image_fields"
        `);
        await queryRunner.query(`
            DROP INDEX "IX_images_panelId" ON "images"
        `);
        await queryRunner.query(`
            DROP INDEX "IX_images_deviceType" ON "images"
        `);
        await queryRunner.query(`
            DROP TABLE "images"
        `);
        await queryRunner.query(`
            DROP TABLE "panels"
        `);
        await queryRunner.query(`
            DROP TABLE "orders"
        `);
    }
}
