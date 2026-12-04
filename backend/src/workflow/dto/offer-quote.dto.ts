import {
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class OfferQuoteDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  quotedPrice!: number;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  adminNotes?: string;

  @IsOptional()
  @IsDateString()
  validUntil?: string;
}
