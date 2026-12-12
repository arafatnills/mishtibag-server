export interface IResolvedReportRange {
	dateFrom: string;
	dateTo: string;
	fromUtc: Date;
	toUtc: Date;
	prevFrom: string;
	prevTo: string;
	prevFromUtc: Date;
	prevToUtc: Date;
	dayCount: number;
}

export interface IReportQueryParams {
	dateFrom?: string;
	dateTo?: string;
	page?: number;
	limit?: number;
	orderSource?: string;
}

export type ReportExportType =
	| "orders"
	| "products"
	| "districts"
	| "customers";
