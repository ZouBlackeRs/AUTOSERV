ALTER TABLE `QuoteRequestService`
ADD COLUMN `basePriceAtRequest` DECIMAL(10, 2) NULL;

UPDATE `QuoteRequestService` AS `requested`
JOIN `Service` AS `service` ON `service`.`id` = `requested`.`serviceId`
SET `requested`.`basePriceAtRequest` = `service`.`basePrice`
WHERE `requested`.`basePriceAtRequest` IS NULL;

ALTER TABLE `QuoteRequestService`
MODIFY COLUMN `basePriceAtRequest` DECIMAL(10, 2) NOT NULL;

INSERT INTO `Service` (`id`, `name`, `description`, `basePrice`, `durationMinutes`, `active`, `createdAt`, `updatedAt`)
SELECT 'a7a5a18e-3c45-4df4-9f35-5c0a3b1a0001', 'Diagnóstico automotriz general', 'Revisión inicial de los sistemas principales para identificar posibles fallas. Reparaciones y refacciones se cotizan por separado.', 450.00, 60, TRUE, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `Service` WHERE `name` = 'Diagnóstico automotriz general');

INSERT INTO `Service` (`id`, `name`, `description`, `basePrice`, `durationMinutes`, `active`, `createdAt`, `updatedAt`)
SELECT 'a7a5a18e-3c45-4df4-9f35-5c0a3b1a0002', 'Diagnóstico eléctrico', 'Pruebas iniciales de batería, alternador y circuitos eléctricos. Reparaciones y refacciones pueden generar cargos adicionales.', 650.00, 90, TRUE, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `Service` WHERE `name` = 'Diagnóstico eléctrico');

INSERT INTO `Service` (`id`, `name`, `description`, `basePrice`, `durationMinutes`, `active`, `createdAt`, `updatedAt`)
SELECT 'a7a5a18e-3c45-4df4-9f35-5c0a3b1a0003', 'Cambio de aceite y filtro (mano de obra)', 'Incluye la mano de obra del cambio. El aceite y el filtro se cobran según la especificación de cada vehículo.', 450.00, 60, TRUE, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `Service` WHERE `name` = 'Cambio de aceite y filtro (mano de obra)');

INSERT INTO `Service` (`id`, `name`, `description`, `basePrice`, `durationMinutes`, `active`, `createdAt`, `updatedAt`)
SELECT 'a7a5a18e-3c45-4df4-9f35-5c0a3b1a0004', 'Afinación preventiva básica (mano de obra)', 'Servicio preventivo inicial; bujías, filtros, fluidos y otros insumos se cotizan de acuerdo con el modelo del vehículo.', 1200.00, 120, TRUE, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `Service` WHERE `name` = 'Afinación preventiva básica (mano de obra)');

INSERT INTO `Service` (`id`, `name`, `description`, `basePrice`, `durationMinutes`, `active`, `createdAt`, `updatedAt`)
SELECT 'a7a5a18e-3c45-4df4-9f35-5c0a3b1a0005', 'Servicio de frenos por eje (mano de obra)', 'Inspección y mano de obra inicial por eje. Balatas, discos, rectificaciones y otras refacciones no están incluidas.', 950.00, 90, TRUE, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `Service` WHERE `name` = 'Servicio de frenos por eje (mano de obra)');

INSERT INTO `Service` (`id`, `name`, `description`, `basePrice`, `durationMinutes`, `active`, `createdAt`, `updatedAt`)
SELECT 'a7a5a18e-3c45-4df4-9f35-5c0a3b1a0006', 'Alineación y balanceo', 'Precio inicial sujeto a las dimensiones del rin y al estado de la suspensión. Reparaciones adicionales se cotizan por separado.', 850.00, 60, TRUE, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `Service` WHERE `name` = 'Alineación y balanceo');

INSERT INTO `Service` (`id`, `name`, `description`, `basePrice`, `durationMinutes`, `active`, `createdAt`, `updatedAt`)
SELECT 'a7a5a18e-3c45-4df4-9f35-5c0a3b1a0007', 'Revisión de suspensión y dirección', 'Inspección inicial de componentes de suspensión y dirección. Refacciones y trabajos de reparación se cotizan tras la evaluación.', 550.00, 60, TRUE, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `Service` WHERE `name` = 'Revisión de suspensión y dirección');

INSERT INTO `Service` (`id`, `name`, `description`, `basePrice`, `durationMinutes`, `active`, `createdAt`, `updatedAt`)
SELECT 'a7a5a18e-3c45-4df4-9f35-5c0a3b1a0008', 'Diagnóstico de aire acondicionado', 'Diagnóstico inicial del sistema y sus controles. Refrigerante, recargas, reparaciones y refacciones se cotizan aparte.', 650.00, 90, TRUE, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `Service` WHERE `name` = 'Diagnóstico de aire acondicionado');
