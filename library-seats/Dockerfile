FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

COPY library-seats.Api/library-seats.Api.csproj library-seats.Api/
RUN dotnet restore library-seats.Api/library-seats.Api.csproj

COPY library-seats.Api/ library-seats.Api/
RUN dotnet publish library-seats.Api/library-seats.Api.csproj -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=build /app/publish ./

USER $APP_UID
ENV ASPNETCORE_URLS=http://0.0.0.0:8080
EXPOSE 8080

ENTRYPOINT ["dotnet", "library-seats.Api.dll"]
