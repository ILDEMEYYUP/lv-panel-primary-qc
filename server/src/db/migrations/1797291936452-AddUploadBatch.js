/**
 * @typedef {import('typeorm').MigrationInterface} MigrationInterface
 * @typedef {import('typeorm').QueryRunner} QueryRunner
 */

/**
 * @class
 * @implements {MigrationInterface}
 */
export class AddUploadBatch1797291936452 {
    name = 'AddUploadBatch1797291936452'

    /**
     * @param {QueryRunner} queryRunner
     */
    async up(queryRunner) {
        await queryRunner.query(`
            ALTER TABLE "images"
            ADD "uploadBatch" uniqueidentifier
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields"
            ADD "inferred" bit NOT NULL CONSTRAINT "DF_4faa54ad894bfc1b8677d1367a9" DEFAULT 0
        `);
        await queryRunner.query(`
            CREATE INDEX "IX_images_uploadBatch" ON "images" ("uploadBatch")
        `);
    }

    /**
     * @param {QueryRunner} queryRunner
     */
    async down(queryRunner) {
        await queryRunner.query(`
            DROP INDEX "IX_images_uploadBatch" ON "images"
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields" DROP CONSTRAINT "DF_4faa54ad894bfc1b8677d1367a9"
        `);
        await queryRunner.query(`
            ALTER TABLE "image_fields" DROP COLUMN "inferred"
        `);
        await queryRunner.query(`
            ALTER TABLE "images" DROP COLUMN "uploadBatch"
        `);
    }
}
