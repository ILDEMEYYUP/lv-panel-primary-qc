/**
 * @typedef {import('typeorm').MigrationInterface} MigrationInterface
 * @typedef {import('typeorm').QueryRunner} QueryRunner
 */

/**
 * @class
 * @implements {MigrationInterface}
 */
export class AddDeviceEdits1797454409465 {
    name = 'AddDeviceEdits1797454409465'

    /**
     * @param {QueryRunner} queryRunner
     */
    async up(queryRunner) {
        await queryRunner.query(`
            CREATE TABLE "device_edits" (
                "id" int NOT NULL IDENTITY(1, 1),
                "deviceId" int NOT NULL,
                "key" nvarchar(50) NOT NULL,
                "previousValue" nvarchar(500),
                "value" nvarchar(500),
                "editedAt" datetime2 NOT NULL,
                CONSTRAINT "PK_4af3b7fbf412ca4161c0434847d" PRIMARY KEY ("id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IX_device_edits_deviceId" ON "device_edits" ("deviceId")
        `);
        await queryRunner.query(`
            ALTER TABLE "device_edits"
            ADD CONSTRAINT "FK_36583b54c4e7b02ef6ada6f6d9a" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    }

    /**
     * @param {QueryRunner} queryRunner
     */
    async down(queryRunner) {
        await queryRunner.query(`
            ALTER TABLE "device_edits" DROP CONSTRAINT "FK_36583b54c4e7b02ef6ada6f6d9a"
        `);
        await queryRunner.query(`
            DROP INDEX "IX_device_edits_deviceId" ON "device_edits"
        `);
        await queryRunner.query(`
            DROP TABLE "device_edits"
        `);
    }
}
