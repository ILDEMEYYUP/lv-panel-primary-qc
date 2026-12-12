/**
 * @typedef {import('typeorm').MigrationInterface} MigrationInterface
 * @typedef {import('typeorm').QueryRunner} QueryRunner
 */

/**
 * @class
 * @implements {MigrationInterface}
 */
export class AddDevices1797092718769 {
    name = 'AddDevices1797092718769'

    /**
     * @param {QueryRunner} queryRunner
     */
    async up(queryRunner) {
        await queryRunner.query(`
            CREATE TABLE "devices" (
                "id" int NOT NULL IDENTITY(1, 1),
                "panelId" int NOT NULL,
                "deviceType" nvarchar(40) NOT NULL,
                "mergeKey" nvarchar(100) NOT NULL,
                "tag" nvarchar(50),
                "designation" nvarchar(50),
                "yellowLabel" nvarchar(200),
                "createdAt" datetime2 NOT NULL CONSTRAINT "DF_45fcd638554df7c1f01dfc3efbf" DEFAULT getdate(),
                "updatedAt" datetime2 NOT NULL CONSTRAINT "DF_2bfd9d38c6d7a09316e72d4d5e1" DEFAULT getdate(),
                CONSTRAINT "UQ_devices_type_mergeKey" UNIQUE ("deviceType", "mergeKey"),
                CONSTRAINT "PK_b1514758245c12daf43486dd1f0" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IX_devices_panelId" ON "devices" ("panelId")
        `);
        await queryRunner.query(`
            CREATE TABLE "device_fields" (
                "id" int NOT NULL IDENTITY(1, 1),
                "deviceId" int NOT NULL,
                "key" nvarchar(50) NOT NULL,
                "value" nvarchar(500),
                "sourceImageId" uniqueidentifier,
                CONSTRAINT "UQ_device_fields_device_key" UNIQUE ("deviceId", "key"),
                CONSTRAINT "PK_915fc2c3c3ff63c0df50e82b60c" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IX_device_fields_key_value" ON "device_fields" ("key", "value")
        `);
        await queryRunner.query(`
            ALTER TABLE "orders"
            ADD "customer" nvarchar(200)
        `);
        await queryRunner.query(`
            ALTER TABLE "orders"
            ADD "cubicleType" nvarchar(100)
        `);
        await queryRunner.query(`
            ALTER TABLE "orders"
            ADD "controlledBy" nvarchar(100)
        `);
        await queryRunner.query(`
            ALTER TABLE "panels"
            ADD "position" int
        `);
        await queryRunner.query(`
            ALTER TABLE "panels"
            ADD "isEmpty" bit NOT NULL CONSTRAINT "DF_f2f31692ac8e985cfd0e9db71ec" DEFAULT 0
        `);
        await queryRunner.query(`
            ALTER TABLE "panels"
            ADD "lot" nvarchar(50)
        `);
        await queryRunner.query(`
            ALTER TABLE "panels"
            ADD "panoSira" nvarchar(50)
        `);
        await queryRunner.query(`
            ALTER TABLE "panels"
            ADD "typical" nvarchar(50)
        `);
        await queryRunner.query(`
            ALTER TABLE "images"
            ADD "deviceId" int
        `);
        await queryRunner.query(`
            ALTER TABLE "images"
            ADD "face" nvarchar(20)
        `);
        await queryRunner.query(`
            ALTER TABLE "images"
            ADD "sha256" char(64)
        `);
        await queryRunner.query(`
            ALTER TABLE "images"
            ADD "originalPath" nvarchar(500)
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields"
            ADD "score" int
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields"
            ADD "note" nvarchar(300)
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields"
            ADD "reviewStatus" nvarchar(20) NOT NULL CONSTRAINT "DF_7030a0dac874198126db41ddb53" DEFAULT 'pending'
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields"
            ADD "reviewedValue" nvarchar(500)
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields"
            ADD "reviewedBy" nvarchar(100)
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields"
            ADD "reviewedAt" datetime2
        `);
        await queryRunner.query(`
            CREATE INDEX "IX_images_deviceId" ON "images" ("deviceId")
        `);
        await queryRunner.query(`
            CREATE INDEX "IX_images_sha256" ON "images" ("sha256")
        `);
        await queryRunner.query(`
            CREATE INDEX "IX_images_status" ON "images" ("status")
        `);
        await queryRunner.query(`
            CREATE INDEX "IX_image_fields_reviewStatus" ON "image_fields" ("reviewStatus")
        `);
        await queryRunner.query(`
            ALTER TABLE "images"
            ADD CONSTRAINT "CK_images_status" CHECK (
                    "status" IN ('uploaded', 'extracted', 'reviewed')
                )
        `);
        await queryRunner.query(`
            ALTER TABLE "devices"
            ADD CONSTRAINT "FK_b34e2335a3ca54e67c716d966f5" FOREIGN KEY ("panelId") REFERENCES "panels"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "device_fields"
            ADD CONSTRAINT "FK_877a2441cdcc26662f507517149" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "device_fields"
            ADD CONSTRAINT "FK_24263aa048d7be1b8e540ee0986" FOREIGN KEY ("sourceImageId") REFERENCES "images"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "images"
            ADD CONSTRAINT "FK_e9782aab4f33df7983dffed3464" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
    }

    /**
     * @param {QueryRunner} queryRunner
     */
    async down(queryRunner) {
        await queryRunner.query(`
            ALTER TABLE "images" DROP CONSTRAINT "FK_e9782aab4f33df7983dffed3464"
        `);
        await queryRunner.query(`
            ALTER TABLE "device_fields" DROP CONSTRAINT "FK_24263aa048d7be1b8e540ee0986"
        `);
        await queryRunner.query(`
            ALTER TABLE "device_fields" DROP CONSTRAINT "FK_877a2441cdcc26662f507517149"
        `);
        await queryRunner.query(`
            ALTER TABLE "devices" DROP CONSTRAINT "FK_b34e2335a3ca54e67c716d966f5"
        `);
        await queryRunner.query(`
            ALTER TABLE "images" DROP CONSTRAINT "CK_images_status"
        `);
        await queryRunner.query(`
            DROP INDEX "IX_image_fields_reviewStatus" ON "image_fields"
        `);
        await queryRunner.query(`
            DROP INDEX "IX_images_status" ON "images"
        `);
        await queryRunner.query(`
            DROP INDEX "IX_images_sha256" ON "images"
        `);
        await queryRunner.query(`
            DROP INDEX "IX_images_deviceId" ON "images"
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields" DROP COLUMN "reviewedAt"
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields" DROP COLUMN "reviewedBy"
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields" DROP COLUMN "reviewedValue"
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields" DROP CONSTRAINT "DF_7030a0dac874198126db41ddb53"
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields" DROP COLUMN "reviewStatus"
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields" DROP COLUMN "note"
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields" DROP COLUMN "score"
        `);
        await queryRunner.query(`
            ALTER TABLE "images" DROP COLUMN "originalPath"
        `);
        await queryRunner.query(`
            ALTER TABLE "images" DROP COLUMN "sha256"
        `);
        await queryRunner.query(`
            ALTER TABLE "images" DROP COLUMN "face"
        `);
        await queryRunner.query(`
            ALTER TABLE "images" DROP COLUMN "deviceId"
        `);
        await queryRunner.query(`
            ALTER TABLE "panels" DROP COLUMN "typical"
        `);
        await queryRunner.query(`
            ALTER TABLE "panels" DROP COLUMN "panoSira"
        `);
        await queryRunner.query(`
            ALTER TABLE "panels" DROP COLUMN "lot"
        `);
        await queryRunner.query(`
            ALTER TABLE "panels" DROP CONSTRAINT "DF_f2f31692ac8e985cfd0e9db71ec"
        `);
        await queryRunner.query(`
            ALTER TABLE "panels" DROP COLUMN "isEmpty"
        `);
        await queryRunner.query(`
            ALTER TABLE "panels" DROP COLUMN "position"
        `);
        await queryRunner.query(`
            ALTER TABLE "orders" DROP COLUMN "controlledBy"
        `);
        await queryRunner.query(`
            ALTER TABLE "orders" DROP COLUMN "cubicleType"
        `);
        await queryRunner.query(`
            ALTER TABLE "orders" DROP COLUMN "customer"
        `);
        await queryRunner.query(`
            DROP INDEX "IX_device_fields_key_value" ON "device_fields"
        `);
        await queryRunner.query(`
            DROP TABLE "device_fields"
        `);
        await queryRunner.query(`
            DROP INDEX "IX_devices_panelId" ON "devices"
        `);
        await queryRunner.query(`
            DROP TABLE "devices"
        `);
    }
}
