export interface Coordinates {
  lat: number;
  lng: number;
}

export interface Cleaner {
  id: string;
  name: string;
  address: string;
  coordinates?: Coordinates;
}

export interface JobSite {
  address: string;
  arrivalTime: string;
  buildingName?: string;
  coordinates?: Coordinates;
}

export interface Vehicle {
  capacity: number;
  driverName: string;
  driverAddress: string;
  coordinates?: Coordinates;
}

export interface RouteStep {
  order: number;
  description: string;
  address: string;
  estimatedTime?: string;
  activity: 'PICKUP' | 'DROPOFF' | 'START' | 'END';
  person?: string;
  drivingTimeToNext?: string;
  trafficLevel?: 'LIGHT' | 'MODERATE' | 'HEAVY';
}

export interface RoutePlan {
  totalDistance?: string;
  totalDuration?: string;
  arrivalAtJob?: string;
  individualDrivingSaved?: string;
  steps: RouteStep[];
  summary: string;
  reasoning?: string;
  recommendations?: string[];
  weatherAlert?: string;
}

export interface LocationInfo {
  name: string;
  formattedAddress: string;
  summary: string;
  googleMapsUri: string;
}