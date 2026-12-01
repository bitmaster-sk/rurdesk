import { MessageRecipientType } from '../constant/message-recipient-type.enum';

export interface Conversation {
    idRecipient: number;
    idMessageRecipientType: MessageRecipientType;
    name: string;
    /** Translation key of what the chat is: of a project, a team or a user. */
    kindKey: string;
    /** Background and letters of the avatar; without letters it takes them from the name. */
    color: string;
    initials: string | null;
    idCreator: number | null;
    url: (string | number)[];
    unreadKey: string;
    isDisabled?: boolean;
}
