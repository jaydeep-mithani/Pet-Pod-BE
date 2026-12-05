import { Module } from '@nestjs/common';
import { ChatModule } from '../chat/chat.module';
import { MessageNotificationsService } from './message-notifications.service';

@Module({
  imports: [ChatModule],
  providers: [MessageNotificationsService],
  exports: [MessageNotificationsService],
})
export class NotificationsModule {}
