import { IsIn } from 'class-validator';

export class DecideQuoteDto {
  @IsIn(['ACCEPTED', 'DECLINED'])
  decision!: 'ACCEPTED' | 'DECLINED';
}
