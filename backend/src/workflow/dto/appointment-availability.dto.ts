import { IsOptional, IsUUID, Matches } from 'class-validator';

export class AppointmentAvailabilityDto {
  @IsUUID()
  quoteRequestId!: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha debe tener el formato AAAA-MM-DD.',
  })
  date?: string;
}
