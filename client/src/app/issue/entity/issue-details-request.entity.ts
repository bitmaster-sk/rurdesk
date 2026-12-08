import { IssueInfoSection } from '../constants/issue-info-section.enum';

/** A request to open the Details of a task at one section. */
export interface IssueDetailsRequest {
    section: IssueInfoSection;
    /** The pressed element; focus returns to it when the sheet closes. */
    origin: HTMLElement;
}
