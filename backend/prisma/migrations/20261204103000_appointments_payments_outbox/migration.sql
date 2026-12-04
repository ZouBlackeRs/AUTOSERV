ALTER TABLE `QuoteRequestService`
ADD COLUMN `durationMinutesAtRequest` INTEGER NULL;

UPDATE `QuoteRequestService` AS `requested`
JOIN `Service` AS `service` ON `service`.`id` = `requested`.`serviceId`
SET `requested`.`durationMinutesAtRequest` = `service`.`durationMinutes`
WHERE `requested`.`durationMinutesAtRequest` IS NULL;

ALTER TABLE `QuoteRequestService`
MODIFY COLUMN `durationMinutesAtRequest` INTEGER NOT NULL;

ALTER TABLE `Appointment`
MODIFY COLUMN `status` ENUM(
    'REQUESTED',
    'PENDING_PAYMENT',
    'CONFIRMED',
    'CANCELLED',
    'COMPLETED'
) NOT NULL DEFAULT 'REQUESTED',
ADD COLUMN `holdExpiresAt` DATETIME(3) NULL;

CREATE TABLE `AppointmentPayment` (
    `id` VARCHAR(191) NOT NULL,
    `appointmentId` VARCHAR(191) NOT NULL,
    `paypalOrderId` VARCHAR(191) NULL,
    `paypalCaptureId` VARCHAR(191) NULL,
    `captureRequestId` VARCHAR(191) NOT NULL,
    `refundRequestId` VARCHAR(191) NOT NULL,
    `amount` DECIMAL(10, 2) NOT NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'MXN',
    `status` ENUM(
        'PENDING',
        'CAPTURING',
        'CAPTURED',
        'REFUNDING',
        'REFUNDED',
        'FAILED',
        'EXPIRED'
    ) NOT NULL DEFAULT 'PENDING',
    `capturedAt` DATETIME(3) NULL,
    `refundedAt` DATETIME(3) NULL,
    `failureReason` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    UNIQUE INDEX `AppointmentPayment_paypalOrderId_key` (`paypalOrderId`),
    UNIQUE INDEX `AppointmentPayment_paypalCaptureId_key` (`paypalCaptureId`),
    UNIQUE INDEX `AppointmentPayment_captureRequestId_key` (`captureRequestId`),
    UNIQUE INDEX `AppointmentPayment_refundRequestId_key` (`refundRequestId`),
    INDEX `AppointmentPayment_appointmentId_status_idx` (`appointmentId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `NotificationOutbox` (
    `id` VARCHAR(191) NOT NULL,
    `eventKey` VARCHAR(191) NOT NULL,
    `appointmentId` VARCHAR(191) NULL,
    `recipient` VARCHAR(191) NOT NULL,
    `subject` VARCHAR(191) NOT NULL,
    `textBody` TEXT NOT NULL,
    `status` ENUM('PENDING', 'PROCESSING', 'SENT', 'FAILED') NOT NULL DEFAULT 'PENDING',
    `availableAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `lockedAt` DATETIME(3) NULL,
    `sentAt` DATETIME(3) NULL,
    `lastError` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    UNIQUE INDEX `NotificationOutbox_eventKey_key` (`eventKey`),
    INDEX `NotificationOutbox_status_availableAt_idx` (`status`, `availableAt`),
    INDEX `NotificationOutbox_appointmentId_idx` (`appointmentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `AppointmentPayment`
ADD CONSTRAINT `AppointmentPayment_appointmentId_fkey`
FOREIGN KEY (`appointmentId`) REFERENCES `Appointment`(`id`)
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `NotificationOutbox`
ADD CONSTRAINT `NotificationOutbox_appointmentId_fkey`
FOREIGN KEY (`appointmentId`) REFERENCES `Appointment`(`id`)
ON DELETE SET NULL ON UPDATE CASCADE;
