export interface TrackAuthor {
    idUser: number;
    name: string;
    colorAvatarBg: string;
    avatarInitials?: string | null;
    isActive?: boolean;
}

export interface Track {
    idTrack: number;
    idUser: number;
    idIssue: number;
    idIssuePublic: number;
    idProject: number;
    issueTitle: string;
    tracked: number | null;
    startAt: Date | null;
    endAt: Date | null;
    note: string | null;
    author?: TrackAuthor | null;
}

export interface CreateTrackReq {
    idIssue: number;
    tracked?: number | null;
    startAt?: Date | null;
    endAt?: Date | null;
    note?: string | null;
}

export interface TrackUpdate extends CreateTrackReq {
    idTrack: number;
}
